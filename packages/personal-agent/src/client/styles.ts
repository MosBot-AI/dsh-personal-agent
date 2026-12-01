export const inboxStyles = `
.dshpa-inbox {
  --dshpa-base: var(--dsw-alias-bg-base);
  --dshpa-layer: var(--dsw-alias-card-fill, var(--dsw-alias-bg-layer-1));
  --dshpa-line: var(--dsw-alias-border-l3, var(--dsw-alias-border-l1));
  --dshpa-ink: var(--dsw-alias-label-primary);
  --dshpa-muted: var(--dsw-alias-label-secondary);
  --dshpa-accent: var(--dsw-alias-state-business-primary);
  --dshpa-hover: var(--dsw-alias-interactive-bg-hover);
  --dshpa-danger: var(--dsw-alias-state-error-primary);
  --dshpa-success: var(--dsw-alias-state-success-primary);
  --dshpa-warning: var(--dsw-alias-state-warn-label, var(--dsw-alias-state-warn-primary));
  --dshpa-content-width: 960px;
  container: dshpa-inbox / inline-size;
  box-sizing: border-box;
  width: 100%;
  height: 100%;
  min-width: 0;
  overflow: auto;
  padding: 28px clamp(16px, 4vw, 48px) 48px;
  background: var(--dshpa-base);
  color: var(--dshpa-ink);
  font-family: var(--dsw-font-family, inherit);
  font-size: var(--dsh-content-font-size, 14px);
  line-height: 1.6;
}
html[data-platform="darwin"] .dshpa-inbox { padding-top: calc(28px + var(--dsh-frame-top-clearance, 0px)); }
.dshpa-inbox *, .dshpa-inbox *::before, .dshpa-inbox *::after { box-sizing: border-box; }
.dshpa-inbox :where(h1,h2,h3,h4,p,dl,pre) { margin: 0; }
.dshpa-inbox h1 { font-size: 20px; line-height: 28px; font-weight: 500; }
.dshpa-inbox h2 { font-size: 1em; font-weight: 600; }
.dshpa-inbox h3 { font-size: 1em; font-weight: 600; }
.dshpa-inbox h4 { font-size: .93em; font-weight: 600; }
.dshpa-inbox :is(code,pre) { font-family: var(--ds-font-family-code, monospace); font-size: var(--dsh-code-font-size, 11px); }
.dshpa-kicker { color: var(--dshpa-muted); font-size: .86em; }
.dshpa-muted { color: var(--dshpa-muted); }
.dshpa-header, .dshpa-columns, .dshpa-banner, .dshpa-inbox > .dshpa-card { max-width: var(--dshpa-content-width); margin-inline: auto; }
.dshpa-header { display: flex; flex-wrap: wrap; gap: 12px 16px; justify-content: space-between; align-items: end; padding-bottom: 16px; border-bottom: 1px solid var(--dshpa-line); }
.dshpa-header > div { min-width: 0; }
.dshpa-header h1 { margin-block: 2px; }
.dshpa-header-actions, .dshpa-actions { display: flex; align-items: center; flex-wrap: wrap; gap: 8px; }
.dshpa-header-actions { justify-content: flex-end; }
.dshpa-connection, .dshpa-status { display: inline-flex; align-items: center; gap: 6px; color: var(--dshpa-muted); font-size: .86em; font-weight: 500; }
.dshpa-connection::before, .dshpa-status::before { width: 6px; height: 6px; flex: none; border-radius: 50%; corner-shape: round; background: currentColor; content: ''; }
.dshpa-status:is([data-state="running"],[data-state="verifying"]) { color: var(--dshpa-accent); }
.dshpa-status:is([data-state="waiting_input"],[data-state="uncertain"],[data-state="blocked"]) { color: var(--dshpa-warning); }
.dshpa-status[data-state="failed"] { color: var(--dshpa-danger); }
.dshpa-connection[data-ready="true"], .dshpa-status:is([data-state="accepted"],[data-state="completed"],[data-state="delivered"],[data-state="read"]) { color: var(--dshpa-success); }
.dshpa-banner, .dshpa-inbox > .dshpa-card { margin-top: 12px; }
.dshpa-banner { padding: 8px 12px; border-radius: var(--dsw-radius-sm, 8px); background: var(--dshpa-layer); color: var(--dshpa-muted); }
.dshpa-columns.dshpa-pending { margin-top: 24px; }
.dshpa-columns {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  grid-template-areas: "today" "detail" "work";
  gap: 24px;
  margin-top: 24px;
}
.dshpa-today { grid-area: today; }
.dshpa-detail-slot { grid-area: detail; }
.dshpa-work { grid-area: work; }
.dshpa-detail-slot:empty { display: none; }
@container dshpa-inbox (min-width: 680px) {
  .dshpa-columns {
    grid-template-columns: minmax(260px, .85fr) minmax(300px, 1.15fr);
    grid-template-rows: auto 1fr;
    grid-template-areas: "today detail" "today work";
    align-items: start;
  }
}
@container dshpa-inbox (max-width: 440px) {
  .dshpa-header { align-items: start; flex-direction: column; }
  .dshpa-header-actions { justify-content: start; }
}
.dshpa-today, .dshpa-work, .dshpa-detail, .dshpa-detail-slot { display: grid; align-content: start; min-width: 0; gap: 16px; }
.dshpa-filter { width: 100%; }
.dshpa-section { display: grid; min-width: 0; gap: 10px; padding-bottom: 16px; border-bottom: 1px solid var(--dshpa-line); }
.dshpa-section h2 { display: flex; align-items: center; gap: 8px; }
.dshpa-section h2 > span { background: var(--dshpa-layer); color: var(--dshpa-muted); font-size: .8em; line-height: 1; padding: 4px 6px; border-radius: var(--dsw-radius-md, 12px); corner-shape: round; }
.dshpa-card, .dshpa-empty { display: grid; min-width: 0; gap: 10px; padding: 12px; border: 1px solid var(--dshpa-line); border-radius: var(--dsw-radius-md, 12px); background: var(--dshpa-layer); overflow-wrap: anywhere; }
.dshpa-attention { border-inline-start: 3px solid var(--dshpa-accent); }
.dshpa-summary { font-weight: 500; }
.dshpa-knowledge pre { white-space: pre-wrap; }
.dshpa-knowledge pre, .dshpa-knowledge code { overflow-wrap: anywhere; }
.dshpa-fields { display: grid; grid-template-columns: minmax(74px, 28%) minmax(0, 1fr); gap: 5px 10px; font-size: .86em; }
.dshpa-fields dt { color: var(--dshpa-muted); }
.dshpa-fields dd { margin: 0; }
.dshpa-fields code { overflow-wrap: anywhere; }
.dshpa-preview > summary, .dshpa-projects > summary, .dshpa-usage > summary { cursor: pointer; color: var(--dshpa-muted); font-size: .93em; }
.dshpa-preview pre { background: var(--dshpa-base); border-radius: var(--dsw-radius-sm, 8px); padding: 8px; margin-top: 6px; white-space: pre-wrap; overflow-wrap: anywhere; max-height: 160px; overflow: auto; }
.dshpa-task-list, .dshpa-artifacts, .dshpa-deliveries, .dshpa-projects ul { margin: 0; padding: 0; list-style: none; }
.dshpa-task-list { display: grid; gap: 4px; }
.dshpa-inbox :is(button,input,select,textarea) { color: inherit; font: inherit; }
.dshpa-inbox button {
  cursor: pointer;
  min-width: 0;
  min-height: 32px;
  padding: 5px 12px;
  font-size: .93em;
  line-height: 1.5;
  border: 1px solid var(--dshpa-line);
  border-radius: var(--dsw-radius-lg, 16px);
  corner-shape: round;
  background: transparent;
  overflow-wrap: anywhere;
}
.dshpa-inbox button:disabled { cursor: default; opacity: .55; }
.dshpa-inbox :is(a,button,input,select,textarea,summary,.dshpa-artifact-preview):focus-visible {
  outline: var(--dsw-focus-ring-width, 2px) solid var(--dsw-focus-ring-color, var(--dshpa-accent));
  outline-offset: 2px;
}
.dshpa-inbox a { color: var(--dsw-alias-brand-text); }
.dshpa-inbox button.dshpa-primary { color: var(--dsw-alias-label-primary-foreground, var(--dsw-alias-label-primary-inverted)); border-color: transparent; background: var(--dsw-alias-button-primary-fill); }
.dshpa-inbox button.dshpa-danger { color: var(--dshpa-danger); }
.dshpa-inbox button.dshpa-task-row { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 4px 10px; width: 100%; text-align: start; padding: 8px 10px; border-radius: var(--dsw-radius-sm, 8px); corner-shape: var(--dsw-corner-shape, round); }
.dshpa-inbox button.dshpa-task-row > small { flex: 1 1 100%; color: var(--dshpa-muted); font-size: .86em; }
.dshpa-inbox button.dshpa-task-row[aria-current="true"] { border-color: var(--dsw-alias-border-selected, var(--dshpa-accent)); background: var(--dsw-alias-interactive-bg-active, var(--dshpa-hover)); }
.dshpa-form { display: grid; min-width: 0; gap: 10px; }
.dshpa-form label { display: grid; gap: 4px; color: var(--dshpa-muted); font-size: .86em; }
.dshpa-inbox :is(input:not([type="checkbox"]):not([type="radio"]),select,textarea) {
  width: 100%;
  min-width: 0;
  min-height: 32px;
  padding: 6px 10px;
  font-size: var(--dsh-content-font-size, 14px);
  border: 1px solid var(--dshpa-line);
  border-radius: var(--dsw-radius-sm, 8px);
  background: var(--dshpa-base);
  color: var(--dshpa-ink);
}
.dshpa-inbox :is(input,textarea)::placeholder { color: var(--dshpa-muted); }
.dshpa-inbox :is(input[type="checkbox"],input[type="radio"]) { accent-color: var(--dshpa-accent); }
.dshpa-inbox textarea { resize: vertical; }
.dshpa-form button { justify-self: start; }
.dshpa-detail-head { display: flex; flex-wrap: wrap; gap: 8px 12px; align-items: start; justify-content: space-between; min-width: 0; }
.dshpa-detail-head > div { min-width: 0; }
.dshpa-detail-head h2 { font-size: 1.28em; line-height: 1.4; margin-top: 4px; overflow-wrap: anywhere; }
.dshpa-detail-head h2:focus { outline: none; }
.dshpa-artifacts li, .dshpa-projects li { display: grid; gap: 2px; border-top: 1px solid var(--dshpa-line); padding: 8px 0; }
.dshpa-artifacts li { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px 12px; }
.dshpa-artifacts li > div:last-child { margin-inline-start: auto; }
.dshpa-artifact-preview { margin: 0; max-height: 240px; overflow: auto; padding: 8px; white-space: pre-wrap; overflow-wrap: anywhere; border: 1px solid var(--dshpa-line); border-radius: var(--dsw-radius-sm, 8px); background: var(--dshpa-base); }
.dshpa-artifacts small { display: block; color: var(--dshpa-muted); }
.dshpa-deliveries { display: flex; flex-wrap: wrap; gap: 8px; }
.dshpa-projects ul { padding-top: 8px; }
@media (hover: hover) {
  .dshpa-inbox button:not(:disabled):hover { background: var(--dshpa-hover); }
  .dshpa-inbox button.dshpa-primary:not(:disabled):hover { background: var(--dsw-alias-button-primary-hover); }
  .dshpa-inbox button.dshpa-danger:not(:disabled):hover { background: var(--dsw-alias-interactive-bg-hover-danger, var(--dshpa-hover)); }
}
@media (pointer: coarse) {
  .dshpa-inbox :is(input:not([type="checkbox"]):not([type="radio"]),select,textarea) { font-size: max(16px, var(--dsh-content-font-size, 14px)); }
}
`
