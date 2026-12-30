//! Advances with italic correction, height and depth for 7pt Greek scripts.
//! In a TeX Live 2026 10pt article with amsmath, measure
//! \setbox0=\hbox{$\scriptstyle\alpha$} for each letter. Divide the
//! dimensions in points by 10, irrespective of the surrounding math face.
pub(super) fn metrics(glyph: char) -> Option<(f32, f32, f32)> {
    Some(match glyph {
        'α' => (0.519876, 0.301389, 0.),
        'β' => (0.489413, 0.486110, 0.136110),
        'γ' => (0.463107, 0.301389, 0.136110),
        'δ' => (0.388855, 0.486110, 0.),
        'ϵ' => (0.333300, 0.301389, 0.),
        'ε' => (0.377814, 0.301389, 0.),
        'ζ' => (0.409288, 0.486110, 0.136110),
        'η' => (0.437134, 0.301389, 0.136110),
        'θ' => (0.402428, 0.486110, 0.),
        'ϑ' => (0.482898, 0.486110, 0.),
        'ι' => (0.295952, 0.301389, 0.),
        'κ' => (0.468175, 0.301389, 0.),
        'λ' => (0.474307, 0.486110, 0.),
        'μ' => (0.486232, 0.301389, 0.136110),
        'ν' => (0.447572, 0.301389, 0.),
        'ξ' => (0.387761, 0.486110, 0.136110),
        'π' => (0.492747, 0.301389, 0.),
        'ϖ' => (0.686497, 0.301389, 0.),
        'ρ' => (0.414899, 0.301389, 0.136110),
        'ϱ' => (0.414899, 0.301389, 0.136110),
        'σ' => (0.488510, 0.301389, 0.),
        'ς' => (0.361284, 0.301389, 0.068054),
        'τ' => (0.449690, 0.301389, 0.),
        'υ' => (0.468175, 0.301389, 0.),
        'ϕ' => (0.480833, 0.486110, 0.136110),
        'φ' => (0.525975, 0.301389, 0.136110),
        'χ' => (0.499654, 0.301389, 0.136110),
        'ψ' => (0.554286, 0.486110, 0.136110),
        'ω' => (0.528893, 0.301389, 0.),
        'Γ' => (0.494446, 0.478334, 0.),
        'Δ' => (0.656947, 0.478334, 0.),
        'Θ' => (0.613892, 0.478334, 0.),
        'Λ' => (0.547226, 0.478334, 0.),
        'Ξ' => (0.527780, 0.478334, 0.),
        'Π' => (0.590282, 0.478334, 0.),
        'Σ' => (0.570836, 0.478334, 0.),
        'Υ' => (0.613892, 0.478334, 0.),
        'Φ' => (0.570836, 0.478334, 0.),
        'Ψ' => (0.613892, 0.478334, 0.),
        'Ω' => (0.570836, 0.478334, 0.),
        _ => return None,
    })
}

#[cfg(test)]
mod tests {
    use crate::markup::render;

    #[test]
    fn greek_scripts_use_their_own_optical_size_in_each_attachment() {
        for (tex, class, width) in [
            (r"x_\alpha", "rm-flat-index", 11.41403),
            (r"x^\theta", "rm-inline-power", 10.23955),
            (r"x_{\beta}^2", "rm-inline-pair", 11.1094),
            (r"x_{i+\alpha}^2", "rm-inline-pair", 20.38223),
            (r"x^{n+\alpha}", "rm-inline-power", 22.49628),
            (r"x_{\alpha+\Gamma}", "rm-flat-index", 22.4974),
            (r"y_{\Omega}^\Delta", "rm-inline-pair", 12.33107),
            (r"\lambda_{\mu\nu}", "rm-flat-index", 15.6714),
            (r"\sum_{\alpha=1}^{\beta}", "rm-inline-series", 26.3794),
        ] {
            let h = &render(&format!("${tex}$"), true)[0].html;
            let at = h.split_once(class).unwrap_or_else(|| panic!("{tex} {h}")).1;
            let actual = at
                .split_once("width=\"")
                .unwrap()
                .1
                .split_once("em")
                .unwrap()
                .0
                .parse::<f32>()
                .unwrap();
            assert!((10. * actual - width).abs() < 0.002, "{tex} {h}");
            assert_eq!(
                h.matches("<mpadded").count(),
                h.matches("</mpadded>").count()
            );
        }
    }
    #[test]
    fn uppercase_variants_keep_their_upright_mathml_and_unsupported_rows_fall_back() {
        let html = &render(r"$x_{\Omega+\beta}$", true)[0].html;
        assert!(html.contains(r#"<mi mathvariant="normal">Ω</mi>"#));
        assert!(html.contains("<mi>β</mi>"));
        for src in [
            r"$x_{\mathrm{A}}$",
            r"$x_{\alpha^2}$",
            r"$x_{\alpha\,\gamma}$",
            r"$x_{\alpha+\beta+\gamma+\delta}$",
        ] {
            let h = &render(src, true)[0].html;
            assert!(
                h.contains("<msub>") && !h.contains("rm-flat-index"),
                "{src} {h}"
            );
        }
    }
}
