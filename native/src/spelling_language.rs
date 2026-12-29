//! Resolve only the languages offered by spelling and grammar panels.
pub(crate) fn language<'a>(
    request: &str,
    current: &str,
    installed: &'a [String],
) -> Option<&'a str> {
    let (wanted, base) = match request {
        "auto" => (current, None),
        "en-US" => (request, Some("en")),
        "en-GB" | "pt-BR" => (request, None),
        "de-DE" | "fr-FR" | "it-IT" | "es-ES" => (request, Some(&request[..2])),
        _ => return None,
    };
    let find = |needle: &str| {
        installed.iter().map(String::as_str).find(|s| {
            s.replace('_', "-")
                .eq_ignore_ascii_case(&needle.replace('_', "-"))
        })
    };
    find(wanted).or_else(|| base.and_then(find))
}
