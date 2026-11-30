// Styles for the shadow-DOM warning card: tokens + .btn/.stamp/.tag/.mask from docs/design/base.css and
// .guard from docs/design/04-chat.html. Sizes use --u (1px, or 1.25px in large-text mode: host data-text="large");
// 1px lines, accent borders and shadows stay fixed (large-text.md). Fonts are declared on the page (see fonts.ts) under private family
// names, because Chrome ignores @font-face rules inside shadow roots.

/**
 * Windows high contrast (QA6-P1-02): multiply blending and the grain mask turn the stamp black, so the stamp goes
 * flat and uses system colours; the red edge, the numbered flags and the quotes stay visible as real lines.
 */
export const FORCED_COLORS_CSS = `@media (forced-colors:active){
.stamp,.stamp.amber,.stamp.mini{mix-blend-mode:normal;-webkit-mask-image:none;mask-image:none;forced-color-adjust:none;color:CanvasText;background:Canvas;border-color:CanvasText;outline-color:CanvasText}
.guard,.guard.amber{border-color:CanvasText}
.more ol li::before{forced-color-adjust:none;background:CanvasText;color:Canvas}
.quote{text-decoration:underline 2px;text-underline-offset:3px}
.mask{border:1px solid CanvasText}
}`;


/* Urdu mode (Phase 9.1): host dir="rtl" lang="ur". Bundled Noto Nastaliq Urdu (Arabic script only, see
   i18n/urduFont.ts); Latin, brand names and digits keep Fira Sans. Nastaliq is tall, so lines get ~2x height and
   fixed-height controls grow instead of clipping. Arabic script must never get letter-spacing or uppercase. */
export const URDU_CARD_CSS = `
:host([lang="ur"]){--sans:'ScamShield Nastaliq','ScamShield Fira Sans','Fira Sans',system-ui,sans-serif;--serif:'ScamShield Nastaliq','ScamShield Bitter','Bitter',Georgia,serif}
:host([lang="ur"]) .wrap{line-height:2}
:host([lang="ur"]) h3,:host([lang="ur"]) h4{line-height:1.9;letter-spacing:0}
:host([lang="ur"]) .guard h3{font-size:calc(17*var(--u))}
:host([lang="ur"]) .guard p,:host([lang="ur"]) .opinion p,:host([lang="ur"]) .note{line-height:2.05}
:host([lang="ur"]) .btn{height:auto;min-height:calc(36*var(--u));padding-block:calc(3*var(--u)) calc(5*var(--u));line-height:1.9}
:host([lang="ur"]) .tag{height:auto;min-height:calc(26*var(--u));padding-block:calc(1*var(--u)) calc(3*var(--u));line-height:1.8}
:host([lang="ur"]) .meta .tag{height:auto;min-height:calc(24*var(--u))}
:host([lang="ur"]) .stamp{letter-spacing:0;text-transform:none;line-height:1.55;font-weight:700}
:host([lang="ur"]) .stamp.mini{padding:calc(1*var(--u)) calc(10*var(--u)) calc(3*var(--u))}
:host([lang="ur"]) .stamp.mini .big{font-size:calc(20*var(--u))}
:host([lang="ur"]) .guard{grid-template-columns:auto 1fr}
:host([lang="ur"]) .more ol li::before{line-height:1}
:host([lang="ur"]) .mask{font-family:'ScamShield Nastaliq','ScamShield Fira Sans','Fira Sans',system-ui,sans-serif;line-height:1.6;padding:calc(6*var(--u)) calc(5*var(--u)) calc(4*var(--u))}
:host([lang="ur"]) .checking{line-height:2;padding-block:calc(2*var(--u)) calc(6*var(--u))}
:host([lang="ur"]) .rp input{height:auto;min-height:calc(36*var(--u))}
:host([lang="ur"]) details summary{line-height:2}
`;

export const CARD_CSS = `
:host{all:initial;display:block;color-scheme:light;font-size:16px;--u:1px;margin:calc(2*var(--u)) 0 calc(8*var(--u));
  --paper:#EEF1EC;--surface:#FFFFFF;--sunk:#E4E8E2;--ink:#1B2A35;--ink-2:#4A5A66;--ink-3:#5D6973;--line:#D3D9D3;--line-2:#C2CAC3;
  --red:#C4162A;--red-wash:#FBEAEC;--red-line:#F0C3C9;--amber:#A86F00;--amber-ink:#E3A21A;--amber-wash:#FDF3DC;
  --green:#1E7A4C;--green-wash:#E3F1E8;--cloud:#2F6DB5;--cloud-wash:#E7EFF9;
  --serif:'ScamShield Bitter','Bitter',Georgia,serif;--sans:'ScamShield Fira Sans','Fira Sans',system-ui,sans-serif}
*{box-sizing:border-box;margin:0;padding:0}
.wrap{font-family:var(--sans);font-size:1em;line-height:1.5;color:var(--ink);-webkit-font-smoothing:antialiased;width:min(calc(560*var(--u)),100%)}
h3,h4{font-family:var(--serif);font-weight:700;line-height:1.15;letter-spacing:-.01em}
button{font-family:var(--sans)}
:focus-visible{outline:2px solid var(--ink);outline-offset:2px}

.checking{display:flex;width:fit-content;align-items:center;gap:calc(8*var(--u));font-size:calc(12.5*var(--u));color:var(--ink-2);padding:calc(2*var(--u)) calc(4*var(--u))}
.checking .dot{width:calc(7*var(--u));height:calc(7*var(--u));border-radius:50%;background:var(--ink-3);animation:pulse 1.2s ease-in-out infinite}
@keyframes pulse{50%{opacity:.3}}

.guard{background:var(--surface);border:1px solid var(--red-line);border-inline-start:5px solid var(--red);border-radius:calc(12*var(--u));border-start-start-radius:calc(4*var(--u));
  padding:calc(16*var(--u)) calc(18*var(--u)) calc(14*var(--u));display:grid;grid-template-columns:calc(110*var(--u)) 1fr;gap:calc(14*var(--u));box-shadow:0 6px 18px rgba(27,42,53,.10);animation:fade .15s ease-out}
.guard.amber{border-color:#F1DDA8;border-inline-start-color:var(--amber-ink)}
@keyframes fade{from{opacity:0}}
.guard .stamp{align-self:start;justify-self:start;margin-top:calc(4*var(--u))}
.guard h3{font-size:calc(18*var(--u))}
.guard p{font-size:calc(14.5*var(--u));color:var(--ink-2);margin-top:calc(4*var(--u))}
.acts{display:flex;flex-wrap:wrap;gap:calc(8*var(--u));margin-top:calc(12*var(--u));align-items:center}
.meta{display:flex;align-items:center;justify-content:space-between;gap:calc(8*var(--u));flex-wrap:wrap;margin-top:calc(12*var(--u));padding-top:calc(10*var(--u));border-top:1px solid var(--line);font-size:calc(12.5*var(--u));color:var(--ink-2)}
.meta .tags{display:flex;gap:calc(6*var(--u));flex-wrap:wrap}
.meta .tag{height:calc(22*var(--u));font-size:calc(12*var(--u))}

.btn{display:inline-flex;align-items:center;gap:calc(8*var(--u));height:calc(32*var(--u));padding:0 calc(12*var(--u));border-radius:calc(7*var(--u));font-size:calc(13.5*var(--u));font-weight:500;
  border:1px solid var(--ink);background:var(--ink);color:#fff;white-space:nowrap;cursor:pointer}
.btn.ghost{background:transparent;color:var(--ink);border-color:var(--line-2)}
.btn.text{background:transparent;color:var(--ink);border-color:transparent;padding:0 calc(6*var(--u));text-decoration:underline;text-underline-offset:calc(3*var(--u))}
.btn:hover{filter:brightness(1.08)} .btn.ghost:hover,.btn.text:hover{background:var(--paper);filter:none}

.stamp{display:inline-flex;flex-direction:column;align-items:center;font-family:var(--serif);font-weight:900;color:var(--red);
  border:4px solid currentColor;border-radius:calc(12*var(--u));padding:calc(8*var(--u)) calc(22*var(--u)) calc(9*var(--u));outline:2px solid currentColor;outline-offset:5px;
  transform:rotate(-7deg);letter-spacing:.08em;line-height:1;text-transform:uppercase;mix-blend-mode:multiply;
  -webkit-mask-image:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='300' height='300'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='.9' numOctaves='2' seed='4'/%3E%3CfeColorMatrix values='0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 -2.2 1.75'/%3E%3C/filter%3E%3Crect width='300' height='300' filter='url(%23n)'/%3E%3C/svg%3E");
  -webkit-mask-size:300px 300px}
.stamp.amber{color:var(--amber)}
.stamp.mini{border-width:2.5px;outline-width:1.5px;outline-offset:3px;border-radius:calc(7*var(--u));padding:calc(4*var(--u)) calc(10*var(--u)) calc(5*var(--u))}
.stamp.mini .big{font-size:calc(17*var(--u))}

.tag{display:inline-flex;align-items:center;gap:calc(6*var(--u));height:calc(26*var(--u));padding:0 calc(10*var(--u));border-radius:calc(13*var(--u));font-size:calc(13*var(--u));font-weight:500;white-space:nowrap}
.tag svg{width:calc(14*var(--u));height:calc(14*var(--u))}
.tag.local{background:var(--green-wash);color:var(--green)}
.tag.cloud{background:var(--cloud-wash);color:var(--cloud)}
.tag.neutral{background:var(--sunk);color:var(--ink-2)}
.mask{font-family:var(--sans);font-weight:600;font-size:.85em;background:var(--cloud-wash);color:var(--cloud);border-radius:calc(4*var(--u));padding:calc(1*var(--u)) calc(4*var(--u));white-space:nowrap}

.more{margin-top:calc(14*var(--u));padding-top:calc(12*var(--u));border-top:1px solid var(--line);display:grid;gap:calc(12*var(--u))}
.more h4{font-family:var(--sans);font-weight:600;font-size:calc(15*var(--u));letter-spacing:0}
.more ol{list-style:none;display:grid;gap:calc(8*var(--u));counter-reset:n}
.more ol li{counter-increment:n;display:grid;grid-template-columns:calc(22*var(--u)) 1fr;gap:calc(8*var(--u));font-size:calc(14.5*var(--u));color:var(--ink)}
.more ol li::before{content:counter(n);font-weight:600;font-size:calc(12*var(--u));color:#fff;background:var(--red);border-radius:50%;width:calc(20*var(--u));height:calc(20*var(--u));display:grid;place-items:center;margin-top:calc(1*var(--u))}
.more ol.steps li::before{background:var(--ink)}
.amber .more ol.flags li::before{background:var(--ink)}
.opinion{display:grid;gap:calc(8*var(--u))}
.opinion .head{display:flex;align-items:center;gap:calc(8*var(--u));flex-wrap:wrap}
.opinion b{font-weight:600;font-size:calc(15*var(--u))}
.opinion p,.note{font-size:calc(14*var(--u));color:var(--ink-2)}
.quote{color:var(--ink-2);font-style:italic}
.read-row{display:grid;gap:calc(8*var(--u));justify-items:start}
.btn .ic{width:calc(15*var(--u));height:calc(15*var(--u));flex:none}
.read-note{font-size:calc(13*var(--u));color:var(--ink-3)}
.read-missing{display:grid;gap:calc(8*var(--u));justify-items:start;background:var(--paper);border-radius:calc(7*var(--u));padding:calc(10*var(--u)) calc(12*var(--u))}
.report{display:grid;gap:calc(4*var(--u));font-size:calc(14*var(--u))}
.report h4{margin-bottom:calc(2*var(--u))}
.report-list{list-style:disc;padding-inline-start:calc(20*var(--u));display:grid;gap:calc(2*var(--u));color:var(--ink-2)}
.report .share{padding:0;background:none;margin-top:calc(4*var(--u))}

/* Report flow (report-flow.md): grows the card downward, max 360px, buttons stay visible. */
.rp{margin-top:calc(14*var(--u));padding-top:calc(12*var(--u));border-top:1px solid var(--line);display:flex;flex-direction:column;max-height:calc(360*var(--u))}
.rp.done{max-height:none}
.rp-scroll{overflow-y:auto;min-height:0;display:grid;gap:calc(10*var(--u));padding:calc(2*var(--u)) calc(2*var(--u)) calc(4*var(--u))}
.rp h4{font-size:calc(16*var(--u))}
.rp h4:focus{outline:none}
.rp .cap{display:flex;align-items:center;gap:calc(6*var(--u));font-size:calc(13*var(--u));font-weight:500;color:var(--cloud);margin:0}
.rp .cap svg{width:calc(15*var(--u));height:calc(15*var(--u))}
.rp .box.cloud{padding:calc(10*var(--u)) calc(12*var(--u));border:1px dashed #9DB9DD;border-radius:calc(10*var(--u));background:var(--cloud-wash);color:var(--ink);font-size:calc(14*var(--u));line-height:1.7;overflow-wrap:anywhere}
.rp .box.cloud .mask{background:var(--surface);white-space:nowrap}
.rp .legend,.rp .priv{font-size:calc(12.5*var(--u));color:var(--ink-3);margin:0}
.rp .rows{display:grid;gap:calc(4*var(--u));font-size:calc(13.5*var(--u))}
.rp .rows div{display:flex;gap:calc(6*var(--u));flex-wrap:wrap}
.rp .rows dt{color:var(--ink-2)}
.rp .rows dd{font-weight:500}
.rp .hide{display:grid;gap:calc(4*var(--u))}
.rp .hide label{font-size:calc(13.5*var(--u));font-weight:500}
.rp .hide-row{display:flex;gap:calc(8*var(--u))}
.rp input{flex:1;min-width:0;height:calc(32*var(--u));padding:0 calc(10*var(--u));border:1px solid var(--line-2);border-radius:calc(7*var(--u));font:inherit;font-size:calc(14*var(--u));color:var(--ink);background:var(--surface)}
.rp input::placeholder{color:var(--ink-3)}
.rp input:focus-visible{outline:2px solid var(--ink);outline-offset:1px}
.rp .warn{font-size:calc(13.5*var(--u));color:var(--red);font-weight:500;margin:0}
.rp .rp-status{margin-top:calc(6*var(--u))}
.rp .rp-status:empty{display:none}
.rp .rp-acts{flex:none;margin-top:calc(10*var(--u))}
.btn[disabled]{opacity:.45;cursor:not-allowed;filter:none}
details{font-size:calc(13.5*var(--u));color:var(--ink-2)}
details summary{cursor:pointer;font-weight:500;color:var(--ink)}
details .sent{margin-top:calc(6*var(--u));padding:calc(10*var(--u)) calc(12*var(--u));border:1px dashed #9DB9DD;border-radius:calc(10*var(--u));background:var(--surface);color:var(--ink);line-height:1.7}
.opinion .note .ic,.note.hint .ic{width:calc(14*var(--u));height:calc(14*var(--u));vertical-align:-2px;margin-inline-end:calc(5*var(--u));color:var(--cloud)}
.note.hint{margin:calc(10*var(--u)) 0 0}
.askfam{display:flex;flex-wrap:wrap;align-items:center;gap:calc(6*var(--u)) calc(10*var(--u));margin-top:calc(8*var(--u))}
.askfam .note{margin:0;font-size:calc(13.5*var(--u))}
.note.hint b{color:var(--ink);font-weight:600}
.ask-preview{padding:calc(10*var(--u)) calc(12*var(--u));border:1px dashed #9DB9DD;border-radius:calc(10*var(--u));background:var(--cloud-wash);color:var(--ink);font-size:calc(14*var(--u));line-height:1.7;max-height:calc(160*var(--u));overflow-y:auto;overflow-wrap:anywhere}
.ask-preview .mask{background:var(--surface);white-space:nowrap}
.loading{display:flex;gap:calc(8*var(--u));align-items:flex-start;font-size:calc(14*var(--u));color:var(--ink-2)}
.loading .dot{flex:none;width:calc(8*var(--u));height:calc(8*var(--u));margin-top:calc(7*var(--u));border-radius:50%;background:var(--cloud);animation:pulse 1.2s ease-in-out infinite}

.collapsed{display:flex;align-items:center;gap:calc(10*var(--u));flex-wrap:wrap;font-size:calc(13.5*var(--u));color:var(--ink-2);background:var(--surface);
  border:1px solid var(--line);border-radius:calc(12*var(--u));border-start-start-radius:calc(4*var(--u));padding:calc(8*var(--u)) calc(12*var(--u));width:fit-content;max-width:100%}

/* Headings and regions that receive focus from code (not interactive): no box on arrival (QA2-P2-01). */
[tabindex="-1"]:focus{outline:none}
.tag.pending .dot{width:calc(7*var(--u));height:calc(7*var(--u));border-radius:50%;background:var(--ink-3);animation:pulse 1.2s ease-in-out infinite}
.guard p.note.busy{font-size:calc(13.5*var(--u));color:var(--ink-2);background:var(--paper);border-radius:calc(7*var(--u));padding:calc(6*var(--u)) calc(10*var(--u));margin-top:calc(8*var(--u))}
.sr{position:absolute;width:calc(1*var(--u));height:calc(1*var(--u));overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap}

@container (max-width:420px){.guard{grid-template-columns:1fr}}
:host([data-variant="email"]){margin:calc(8*var(--u)) 0 calc(16*var(--u))}
.wrap.email{width:100%;max-width:calc(640*var(--u))}
.email .guard,.email .collapsed{border-radius:calc(12*var(--u));border-start-start-radius:calc(12*var(--u))}
@container (max-width:560px){.email .guard{grid-template-columns:1fr}}
.wrap{container-type:inline-size}
@media (max-width:420px){.guard{grid-template-columns:1fr}}
@media (prefers-reduced-motion:reduce){*{animation:none!important;transition:none!important}}
${FORCED_COLORS_CSS}
:host([data-text="large"]){font-size:20px;--u:1.25px}
${URDU_CARD_CSS}
/* The card's content follows the ScamShield language, but its place follows the page: under an incoming bubble
   on the left of an LTR page even when the card itself is RTL (host data-page-dir, set from the page). */
:host([data-page-dir="ltr"]) .wrap,:host([data-page-dir="ltr"]) .collapsed,:host([data-page-dir="ltr"]) .checking{margin-left:0;margin-right:auto}
:host([data-page-dir="rtl"]) .wrap,:host([data-page-dir="rtl"]) .collapsed,:host([data-page-dir="rtl"]) .checking{margin-right:0;margin-left:auto}
:host([data-page-dir="ltr"]) .chat .guard,:host([data-page-dir="ltr"]) .chat .collapsed{border-radius:calc(12*var(--u));border-top-left-radius:calc(4*var(--u))}
:host([data-page-dir="rtl"]) .chat .guard,:host([data-page-dir="rtl"]) .chat .collapsed{border-radius:calc(12*var(--u));border-top-right-radius:calc(4*var(--u))}
:host([lang="ur"]){--u:1.0625px}
:host([lang="ur"][data-text="large"]){--u:1.33px}
`;
