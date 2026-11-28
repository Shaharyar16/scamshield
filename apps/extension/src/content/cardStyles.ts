// Styles for the shadow-DOM warning card: tokens + .btn/.stamp/.tag/.mask from docs/design/base.css and
// .guard from docs/design/04-chat.html. Fonts are declared on the page (see fonts.ts) under private family
// names, because Chrome ignores @font-face rules inside shadow roots.

export const CARD_CSS = `
:host{all:initial;display:block;color-scheme:light;margin:2px 0 8px;
  --paper:#EEF1EC;--surface:#FFFFFF;--sunk:#E4E8E2;--ink:#1B2A35;--ink-2:#4A5A66;--ink-3:#7F8C97;--line:#D3D9D3;--line-2:#C2CAC3;
  --red:#C4162A;--red-wash:#FBEAEC;--red-line:#F0C3C9;--amber:#A86F00;--amber-ink:#E3A21A;--amber-wash:#FDF3DC;
  --green:#1E7A4C;--green-wash:#E3F1E8;--cloud:#2F6DB5;--cloud-wash:#E7EFF9;
  --serif:'ScamShield Bitter','Bitter',Georgia,serif;--sans:'ScamShield Fira Sans','Fira Sans',system-ui,sans-serif}
*{box-sizing:border-box;margin:0;padding:0}
.wrap{font-family:var(--sans);font-size:16px;line-height:1.5;color:var(--ink);-webkit-font-smoothing:antialiased;width:min(560px,100%)}
h3,h4{font-family:var(--serif);font-weight:700;line-height:1.15;letter-spacing:-.01em}
button{font-family:var(--sans)}
:focus-visible{outline:2px solid var(--ink);outline-offset:2px}

.checking{display:inline-flex;align-items:center;gap:8px;font-size:12.5px;color:var(--ink-2);padding:2px 4px}
.checking .dot{width:7px;height:7px;border-radius:50%;background:var(--ink-3);animation:pulse 1.2s ease-in-out infinite}
@keyframes pulse{50%{opacity:.3}}

.guard{background:var(--surface);border:1px solid var(--red-line);border-left:5px solid var(--red);border-radius:4px 12px 12px 12px;
  padding:16px 18px 14px;display:grid;grid-template-columns:110px 1fr;gap:14px;box-shadow:0 6px 18px rgba(27,42,53,.10);animation:fade .15s ease-out}
.guard.amber{border-color:#F1DDA8;border-left-color:var(--amber-ink)}
@keyframes fade{from{opacity:0}}
.guard .stamp{align-self:start;justify-self:start;margin-top:4px}
.guard h3{font-size:18px}
.guard p{font-size:14.5px;color:var(--ink-2);margin-top:4px}
.acts{display:flex;flex-wrap:wrap;gap:8px;margin-top:12px;align-items:center}
.meta{display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;margin-top:12px;padding-top:10px;border-top:1px solid var(--line);font-size:12.5px;color:var(--ink-2)}
.meta .tags{display:flex;gap:6px;flex-wrap:wrap}
.meta .tag{height:22px;font-size:12px}

.btn{display:inline-flex;align-items:center;gap:8px;height:32px;padding:0 12px;border-radius:7px;font-size:13.5px;font-weight:500;
  border:1px solid var(--ink);background:var(--ink);color:#fff;white-space:nowrap;cursor:pointer}
.btn.ghost{background:transparent;color:var(--ink);border-color:var(--line-2)}
.btn.text{background:transparent;color:var(--ink);border-color:transparent;padding:0 6px;text-decoration:underline;text-underline-offset:3px}
.btn:hover{filter:brightness(1.08)} .btn.ghost:hover,.btn.text:hover{background:var(--paper);filter:none}

.stamp{display:inline-flex;flex-direction:column;align-items:center;font-family:var(--serif);font-weight:900;color:var(--red);
  border:4px solid currentColor;border-radius:12px;padding:8px 22px 9px;outline:2px solid currentColor;outline-offset:5px;
  transform:rotate(-7deg);letter-spacing:.08em;line-height:1;text-transform:uppercase;mix-blend-mode:multiply;
  -webkit-mask-image:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='300' height='300'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='.9' numOctaves='2' seed='4'/%3E%3CfeColorMatrix values='0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 -2.2 1.75'/%3E%3C/filter%3E%3Crect width='300' height='300' filter='url(%23n)'/%3E%3C/svg%3E");
  -webkit-mask-size:300px 300px}
.stamp.amber{color:var(--amber)}
.stamp.mini{border-width:2.5px;outline-width:1.5px;outline-offset:3px;border-radius:7px;padding:4px 10px 5px}
.stamp.mini .big{font-size:17px}

.tag{display:inline-flex;align-items:center;gap:6px;height:26px;padding:0 10px;border-radius:13px;font-size:13px;font-weight:500;white-space:nowrap}
.tag svg{width:14px;height:14px}
.tag.local{background:var(--green-wash);color:var(--green)}
.tag.cloud{background:var(--cloud-wash);color:var(--cloud)}
.tag.neutral{background:var(--sunk);color:var(--ink-2)}
.mask{font-family:var(--sans);font-weight:600;font-size:.85em;background:var(--cloud-wash);color:var(--cloud);border-radius:4px;padding:1px 6px}

.more{margin-top:14px;padding-top:12px;border-top:1px solid var(--line);display:grid;gap:12px}
.more h4{font-family:var(--sans);font-weight:600;font-size:15px;letter-spacing:0}
.more ol{list-style:none;display:grid;gap:8px;counter-reset:n}
.more ol li{counter-increment:n;display:grid;grid-template-columns:22px 1fr;gap:8px;font-size:14.5px;color:var(--ink)}
.more ol li::before{content:counter(n);font-weight:600;font-size:12px;color:#fff;background:var(--red);border-radius:50%;width:20px;height:20px;display:grid;place-items:center;margin-top:1px}
.more ol.steps li::before{background:var(--ink)}
.amber .more ol.flags li::before{background:var(--ink)}
.opinion{display:grid;gap:8px}
.opinion .head{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
.opinion b{font-weight:600;font-size:15px}
.opinion p,.note{font-size:14px;color:var(--ink-2)}
.quote{color:var(--ink-2);font-style:italic}
.report{display:grid;gap:4px;font-size:14px}
.report h4{margin-bottom:2px}
.report div{padding:6px 10px;background:var(--paper);border-radius:7px}
details{font-size:13.5px;color:var(--ink-2)}
details summary{cursor:pointer;font-weight:500;color:var(--ink)}
details .sent{margin-top:6px;padding:10px 12px;border:1px dashed #9DB9DD;border-radius:10px;background:var(--surface);color:var(--ink);line-height:1.7}
.loading{display:flex;gap:8px;align-items:flex-start;font-size:14px;color:var(--ink-2)}
.loading .dot{flex:none;width:8px;height:8px;margin-top:7px;border-radius:50%;background:var(--cloud);animation:pulse 1.2s ease-in-out infinite}

.collapsed{display:flex;align-items:center;gap:10px;flex-wrap:wrap;font-size:13.5px;color:var(--ink-2);background:var(--surface);
  border:1px solid var(--line);border-radius:4px 12px 12px 12px;padding:8px 12px;width:fit-content;max-width:100%}

.sr{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap}

@container (max-width:420px){.guard{grid-template-columns:1fr}}
:host([data-variant="email"]){margin:8px 0 16px}
.wrap.email{width:100%;max-width:640px}
.email .guard,.email .collapsed{border-radius:12px}
@container (max-width:560px){.email .guard{grid-template-columns:1fr}}
.wrap{container-type:inline-size}
@media (max-width:420px){.guard{grid-template-columns:1fr}}
@media (prefers-reduced-motion:reduce){*{animation:none!important;transition:none!important}}
`;
