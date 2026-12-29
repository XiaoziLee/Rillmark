use super::*;
use lopdf::{Stream, decode_text_string};

fn plan() -> Plan {
    Plan {
        stamp: "0123456789abcdef0123456789abcdef".into(),
        fields: Fields {
            title: "一日游 🪐".into(),
            author: "江南".into(),
            creator: "".into(),
            subject: "手记".into(),
            keywords: "湖泊、桂花".into(),
        },
        headings: [(1, "杭州"), (3, "桂花"), (4, "花期"), (1, "苏州")]
            .into_iter()
            .map(|(level, title)| Entry {
                level,
                title: title.into(),
            })
            .collect(),
    }
}

fn printed(ids: &[usize], change: impl FnOnce(&mut Document)) -> Vec<u8> {
    let mut doc = Document::with_version("1.5");
    let parent = doc.new_object_id();
    let mut pages = vec![];
    for (p, subset) in ids.chunks(3).enumerate() {
        let mut links = vec![];
        for (j, n) in subset.iter().enumerate() {
            let url = doc.add_object(Object::string_literal(format!(
                "urn:rillmark:print:{}:{n}",
                plan().stamp
            )));
            let action = doc.add_object(dictionary! {"S"=>"URI","URI"=>url});
            let y = 620 - (j as i64) * 100;
            let rect = vec![30.into(), (y - 1).into(), 31.into(), y.into()];
            links.push(Object::Reference(doc.add_object(
                dictionary! {"Type"=>"Annot","Subtype"=>"Link","Rect"=>rect,"A"=>action},
            )));
        }
        let url = Object::string_literal("https://example.invalid/a");
        links.push(Object::Reference(doc.add_object(
            dictionary! {"Type"=>"Annot","Subtype"=>"Link","A"=>dictionary!{"S"=>"URI","URI"=>url}},
        )));
        let array = if p == 0 {
            Object::Reference(doc.add_object(links))
        } else {
            Object::Array(links)
        };
        let content = doc.add_object(Stream::new(dictionary! {}, b"q 1 0 0 1 0 0 cm Q".to_vec()));
        let page = doc.add_object(
            dictionary! {"Type"=>"Page","Parent"=>parent,"Contents"=>content,"Annots"=>array,
            "MediaBox"=>vec![0.into(),0.into(),612.into(),792.into()]},
        );
        pages.push(Object::Reference(page));
    }
    doc.set_object(
        parent,
        dictionary! {"Type"=>"Pages","Count"=>pages.len() as i64,"Kids"=>pages},
    );
    let root =
        doc.add_object(dictionary! {"Type"=>"Catalog","Pages"=>parent,"PageMode"=>"UseThumbs"});
    let info = doc.add_object(
        dictionary! {"Producer"=>text_string("system"),"Creator"=>text_string("previous"),
        "Title"=>text_string("old"),"Custom"=>text_string("retain me")},
    );
    doc.trailer.set("Root", root);
    doc.trailer.set("Info", info);
    change(&mut doc);
    let mut bytes = Vec::new();
    doc.save_to(&mut bytes).unwrap();
    bytes
}

fn copy(bytes: Vec<u8>, plan: &Plan) -> Vec<u8> {
    let mut out = Vec::new();
    prepare(bytes, plan).unwrap().save_to(&mut out).unwrap();
    out
}

#[test]
fn keeps_pages_links_and_existing_properties_and_builds_outline_by_level() {
    let source = printed(&[0, 1, 2, 3], |_| {});
    let base = Document::load_mem(&source).unwrap();
    let data = copy(source.clone(), &plan());
    assert!(data.starts_with(&source));
    let doc = Document::load_mem(&data).unwrap();
    let pages = doc.get_pages();
    assert_eq!(pages, base.get_pages());
    for id in pages.values() {
        let page = doc.get_dictionary(*id).unwrap();
        let annots = page.get_deref(b"Annots", &doc).unwrap().as_array().unwrap();
        assert_eq!(annots.len(), 1);
        let original = base
            .get_dictionary(*id)
            .unwrap()
            .get_deref(b"Annots", &base)
            .unwrap()
            .as_array()
            .unwrap();
        assert_eq!(annots[0], *original.last().unwrap());
        assert_eq!(doc.get_page_content(*id), base.get_page_content(*id));
    }
    let info = doc
        .trailer
        .get_deref(b"Info", &doc)
        .unwrap()
        .as_dict()
        .unwrap();
    for (k, v) in [
        ("Title", "一日游 🪐"),
        ("Creator", "previous"),
        ("Producer", "system"),
        ("Author", "江南"),
        ("Subject", "手记"),
        ("Keywords", "湖泊、桂花"),
        ("Custom", "retain me"),
    ] {
        assert_eq!(
            decode_text_string(info.get(k.as_bytes()).unwrap()).unwrap(),
            v
        );
    }
    let root = doc.catalog().unwrap();
    assert_eq!(
        root.get(b"PageMode").unwrap().as_name().unwrap(),
        b"UseThumbs"
    );
    let chain = |d: &Dictionary, k: &[u8]| {
        doc.get_dictionary(d.get(k).unwrap().as_reference().unwrap())
            .unwrap()
    };
    let outline = chain(root, b"Outlines");
    assert_eq!(outline.get(b"Count").unwrap().as_i64().unwrap(), 4);
    let head = chain(outline, b"First");
    assert_eq!(head.get(b"Count").unwrap().as_i64().unwrap(), 2);
    let second = chain(head, b"First");
    let third = chain(second, b"First");
    let last = chain(head, b"Next");
    assert_eq!(last, chain(outline, b"Last"));
    assert_eq!(chain(last, b"Prev"), head);
    assert_eq!(chain(third, b"Parent"), second);
    assert!(!third.has(b"First"));
    for (item, page, y, title) in [
        (head, 1, 620, "杭州"),
        (second, 1, 520, "桂花"),
        (third, 1, 420, "花期"),
        (last, 2, 620, "苏州"),
    ] {
        let dest = item.get(b"Dest").unwrap().as_array().unwrap();
        assert_eq!(dest[0].as_reference().unwrap(), pages[&page]);
        assert_eq!(dest[1].as_name().unwrap(), b"XYZ");
        assert_eq!(dest[3].as_float_f64().unwrap(), y as f64);
        assert_eq!(
            decode_text_string(item.get(b"Title").unwrap()).unwrap(),
            title
        );
    }
}

#[test]
fn metadata_alone_requires_one_explicit_marker() {
    let mut fields = plan();
    fields.headings.clear();
    let source = printed(&[0], |_| {});
    let out = copy(source, &fields);
    let doc = Document::load_mem(&out).unwrap();
    assert!(!doc.catalog().unwrap().has(b"Outlines"));
    assert!(
        doc.trailer
            .get_deref(b"Info", &doc)
            .unwrap()
            .as_dict()
            .unwrap()
            .has(b"Author")
    );
    assert!(prepare(printed(&[1], |_| {}), &fields).is_err());
}

#[test]
fn missing_duplicate_out_of_order_or_stale_destinations_never_get_guessed() {
    for ids in [&[0, 1, 2][..], &[0, 1, 1, 3], &[1, 2, 3, 0], &[0, 1, 2, 4]] {
        assert_eq!(prepare(printed(ids, |_| {}), &plan()).err(), Some(MISMATCH));
    }
    let mut other = plan();
    other.stamp = "a".repeat(32);
    assert_eq!(
        prepare(printed(&[0, 1, 2, 3], |_| {}), &other).err(),
        Some(MISMATCH)
    );
    other.headings[0].level = 7;
    assert!(other.check().is_err());
}

#[test]
fn refuses_encryption_signatures_form_fields_and_existing_outline() {
    for key in ["Perms", "AcroForm", "DSS", "Outlines", "Metadata"] {
        let bytes = printed(&[0, 1, 2, 3], |doc| {
            doc.catalog_mut().unwrap().set(key, dictionary! {})
        });
        assert!(prepare(bytes, &plan()).is_err(), "{key}");
    }
    for d in [
        dictionary! {"Type"=>"Sig"},
        dictionary! {"FT"=>"Sig"},
        dictionary! {"ByteRange"=>true},
    ] {
        let bytes = printed(&[0, 1, 2, 3], |doc| {
            doc.add_object(d);
        });
        assert!(prepare(bytes, &plan()).is_err());
    }
    assert!(
        prepare(
            printed(&[0, 1, 2, 3], |doc| doc
                .trailer
                .set("Encrypt", dictionary! {})),
            &plan()
        )
        .is_err()
    );
}

#[test]
fn publication_never_overwrites_the_original_or_an_existing_copy() {
    let dir = tempfile::tempdir().unwrap();
    let input = dir.path().join("系统打印.pdf");
    let dest = dir.path().join("书签副本.PDF");
    let source = printed(&[0, 1, 2, 3], |_| {});
    fs::write(&input, &source).unwrap();
    assert!(save_copy(&input, &input, &plan()).is_err());
    assert!(save_copy(&input, &dir.path().join("副本.md"), &plan()).is_err());
    let mut stale = plan();
    stale.stamp = "0".repeat(32);
    assert!(save_copy(&input, &dest, &stale).is_err());
    assert!(!dest.exists());
    save_copy(&input, &dest, &plan()).unwrap();
    let bytes = fs::read(&dest).unwrap();
    assert!(bytes.starts_with(&source) && bytes.len() > source.len());
    assert!(save_copy(&input, &dest, &plan()).is_err());
    assert_eq!(fs::read(&input).unwrap(), source);
    assert_eq!(fs::read(&dest).unwrap(), bytes);
    assert_eq!(fs::read_dir(dir.path()).unwrap().count(), 2);
}
