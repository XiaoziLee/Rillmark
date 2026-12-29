# Offline Reveal.js assets

`reveal.js`, `reveal.css` and `reset.css` are the unmodified files under `package/dist/` of the [official reveal.js 6.0.2 package](https://registry.npmjs.org/reveal.js/-/reveal.js-6.0.2.tgz). `LICENSE` is the original MIT notice from that package. `player.js` and `theme.css` are local Rillmark files. No plugins, remote fonts or CDN loaders are needed.

The [npm metadata](https://registry.npmjs.org/reveal.js/6.0.2) provides the archive integrity value `sha512-JYIg5D9aoxoaLeb84O+OvAwsKWdIavVgEDScxtYEXFCT6t6TQrhNtSgogcjdCpdLsWglhJn3zyE3fUOwiH5KEg==`. The compressed archive was verified before extracting the four files.

|File|SHA-256|
|---|---|
|reveal.js|`aa1bbbf2617b23a623b23612cb3c5bdb63de512e652bf20fcfa832b045d37844`|
|reveal.css|`615ee850cbbb98a0f688b60ed37b21819a3f54c9f3e6f20e33e63693ab74a0c0`|
|reset.css|`39413c3490fdcf826427c26ff4c1ee59ea961a0aa8507c18454e0c6dc96c12d8`|
|LICENSE|`b2883e4b610bfa1b4d8fff84c4d4b825cc7d553cbd9fec4777c04068a2859dc0`|

When updating either script, recompute its SHA-256 in Base64, update the two-script CSP in [reveal.rs](../reveal.rs), and run the offline browser test. The license is included in both the application's notices and each exported file.
