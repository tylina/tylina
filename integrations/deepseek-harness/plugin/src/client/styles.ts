export const css = `
.tylina-dsh-open { display:flex; align-items:center; gap:8px; border:0; border-radius:8px; padding:8px 12px;
  color:var(--dsw-alias-label-primary); background:transparent; cursor:pointer; font:inherit; }
.tylina-dsh-open:hover { background:var(--dsw-alias-bg-overlay); }
.tylina-dsh-dialog { width:calc(100vw - 32px); height:calc(100dvh - 32px); max-width:none; max-height:none;
  padding:0; border:1px solid var(--dsw-alias-border-l2); border-radius:12px; overflow:hidden;
  color:var(--dsw-alias-label-primary); background:var(--dsw-alias-bg-base); }
.tylina-dsh-dialog[open] { display:flex; flex-direction:column; }
.tylina-dsh-dialog::backdrop { background:var(--dsw-alias-bg-mask-1); }
.tylina-dsh-bar { min-height:32px; display:flex; align-items:center; gap:12px; padding:0 10px;
  border-bottom:1px solid var(--dsw-alias-border-l2); font:inherit; font-size:12px; }
.tylina-dsh-session { flex:1; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; opacity:.65; }
.tylina-dsh-bar button, .tylina-dsh-error button { border:0; background:transparent; color:inherit; cursor:pointer; font:inherit; }
.tylina-dsh-bar .tylina-dsh-hide { font-size:22px; padding:0 4px; }
.tylina-dsh-editor { flex:1; min-height:0; }
.tylina-dsh-editor[hidden] { display:none; }
.tylina-dsh-project { margin:auto; padding:36px; width:480px; max-width:100%; box-sizing:border-box; }
.tylina-dsh-project h2 { font-size:22px; font-weight:600; margin:20px 0 10px; }
.tylina-dsh-project p { font-size:14px; line-height:1.7; opacity:.7; }
.tylina-dsh-project label { display:flex; flex-direction:column; gap:8px; margin-top:20px; font-size:13px; }
.tylina-dsh-project input, .tylina-dsh-project select { width:100%; padding:9px 10px; font:inherit;
  color:inherit; border:1px solid var(--dsw-alias-border-l2); background:transparent; border-radius:7px; box-sizing:border-box; }
.tylina-dsh-project button { border:1px solid var(--dsw-alias-border-l2); border-radius:7px; padding:9px 14px;
  color:inherit; background:var(--dsw-alias-bg-overlay); font:inherit; cursor:pointer; }
.tylina-dsh-project button:disabled { opacity:.5; cursor:default; }
.tylina-dsh-project-actions { display:flex; gap:10px; justify-content:flex-end; margin:24px 0; }
.tylina-dsh-project a { color:inherit; font-size:12px; opacity:.65; }
.tylina-dsh-directory { font-size:12px; opacity:.6; overflow-wrap:anywhere; margin-top:8px; }
.tylina-dsh-error { display:flex; gap:12px; padding:8px 12px; font-size:12px; line-height:1.5;
  background:var(--dsw-alias-bg-overlay); border-bottom:1px solid var(--dsw-alias-border-l2); }
.tylina-dsh-error span { flex:1; }
@media(max-width:700px) { .tylina-dsh-dialog { width:100vw; height:100dvh; border:0; border-radius:0; }
  .tylina-dsh-bar { flex-wrap:wrap; gap:8px; padding:5px 10px; }
  .tylina-dsh-session { min-width:80px; } .tylina-dsh-project { padding:24px; } }
`
