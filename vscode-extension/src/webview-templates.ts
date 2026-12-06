import type { LocalAnalysisOutput, LocalSlopIssue } from './local-rules';
import type { Finding, SkillAnalysisResult, SkillResult } from './skills';

export interface WebviewAnalysisData {
  file: string;
  filePath?: string;
  score: number;
  patterns: string[];
  suggestions: string[];
  timestamp: Date;
  findings?: Finding[];
  localIssues?: LocalSlopIssue[];
  localAnalysis?: LocalAnalysisOutput;
}

function escapeHtml(text: string): string {
  return String(text)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

const SHARED_SHADCN_CSS = `
  :root {
    --bg: #0A0A0B;
    --card: #121214;
    --card-hover: #18181B;
    --secondary: #1F1F22;
    --fg: #F5F5F4;
    --muted: #A1A1AA;
    --border: #27272A;
    --green: #39FF88;
    --green-dim: rgba(57, 255, 136, 0.12);
    --green-border: rgba(57, 255, 136, 0.3);
    --red: #EF4444;
    --red-dim: rgba(239, 68, 68, 0.12);
    --amber: #F59E0B;
    --amber-dim: rgba(245, 158, 11, 0.12);
    --radius: 12px;
  }
  * { box-sizing: border-box; }
  body {
    margin: 0;
    padding: 28px;
    background-color: var(--bg);
    background-image: radial-gradient(circle at 1px 1px, rgba(255, 255, 255, 0.05) 1px, transparent 0);
    background-size: 24px 24px;
    color: var(--fg);
    font-family: -apple-system, BlinkMacSystemFont, "Inter", "Segoe UI", Roboto, sans-serif;
    line-height: 1.5;
    -webkit-font-smoothing: antialiased;
  }
  .container { max-width: 1080px; margin: 0 auto; display: flex; flex-direction: column; gap: 20px; }
  .mono { font-family: ui-monospace, SFMono-Regular, "JetBrains Mono", Menlo, Monaco, Consolas, monospace; }
  .topbar { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 12px; padding-bottom: 16px; border-bottom: 1px solid var(--border); }
  .brand { display: inline-flex; align-items: center; gap: 10px; font-size: 12px; letter-spacing: 0.08em; text-transform: uppercase; color: var(--green); }
  .brand-dot { width: 8px; height: 8px; border-radius: 999px; background: var(--green); box-shadow: 0 0 10px var(--green); }
  .card { background: var(--card); border: 1px solid var(--border); border-radius: var(--radius); padding: 20px; box-shadow: 0 10px 30px rgba(0, 0, 0, 0.35); }
  .hero-card { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 20px; position: relative; overflow: hidden; }
  h1 { margin: 0 0 6px 0; font-size: 22px; font-weight: 700; letter-spacing: -0.02em; color: var(--fg); }
  h2 { margin: 0 0 14px 0; font-size: 15px; font-weight: 600; color: var(--fg); display: flex; align-items: center; justify-content: space-between; }
  .muted { color: var(--muted); font-size: 13px; }
  .actions { display: flex; flex-wrap: wrap; gap: 10px; }
  .btn { display: inline-flex; align-items: center; gap: 6px; padding: 8px 14px; border-radius: 8px; font-size: 12px; font-weight: 600; cursor: pointer; border: 1px solid var(--border); background: var(--secondary); color: var(--fg); transition: all 0.15s ease; }
  .btn:hover { border-color: #3f3f46; background: #27272A; }
  .btn-primary { background: var(--green); color: #0A0A0B; border-color: var(--green); }
  .btn-primary:hover { background: #5aff9c; border-color: #5aff9c; }
  .score-ring { display: flex; align-items: baseline; gap: 10px; }
  .score-value { font-size: 42px; font-weight: 800; line-height: 1; letter-spacing: -0.03em; }
  .score-good { color: var(--green); }
  .score-warn { color: var(--amber); }
  .score-bad { color: var(--red); }
  .grid-4 { display: grid; grid-template-columns: repeat(auto-fit, minmax(170px, 1fr)); gap: 12px; }
  .stat-card { background: var(--card); border: 1px solid var(--border); border-radius: var(--radius); padding: 16px; }
  .stat-label { font-size: 11px; text-transform: uppercase; letter-spacing: 0.08em; color: var(--muted); margin-bottom: 6px; }
  .stat-value { font-size: 26px; font-weight: 700; color: var(--fg); }
  .badge { display: inline-flex; align-items: center; padding: 2px 8px; border-radius: 999px; font-size: 11px; font-weight: 600; border: 1px solid var(--border); background: var(--secondary); color: var(--muted); }
  .badge-green { background: var(--green-dim); border-color: var(--green-border); color: var(--green); }
  .badge-amber { background: var(--amber-dim); border-color: rgba(245, 158, 11, 0.35); color: var(--amber); }
  .badge-red { background: var(--red-dim); border-color: rgba(239, 68, 68, 0.35); color: var(--red); }
  .issue-list { display: flex; flex-direction: column; gap: 10px; }
  .issue-item { background: #0F0F12; border: 1px solid var(--border); border-left-width: 3px; border-radius: 10px; padding: 14px 16px; transition: border-color 0.15s ease; }
  .issue-item:hover { border-color: #3f3f46; background: var(--card-hover); }
  .issue-item.sev-error { border-left-color: var(--red); }
  .issue-item.sev-warning { border-left-color: var(--amber); }
  .issue-item.sev-info { border-left-color: var(--green); }
  .issue-header { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px; margin-bottom: 6px; }
  .issue-title { font-weight: 600; font-size: 13.5px; color: var(--fg); }
  .issue-desc { font-size: 12.5px; color: var(--muted); margin-bottom: 8px; }
  .issue-fix { font-size: 12px; color: var(--green); background: var(--green-dim); border: 1px solid var(--green-border); border-radius: 6px; padding: 7px 10px; }
  .link-btn { background: transparent; border: none; padding: 0; color: var(--green); cursor: pointer; font-size: 12px; text-decoration: underline; text-underline-offset: 3px; }
  .toolbar { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 10px; margin-bottom: 14px; }
  .search-input { background: #0A0A0B; border: 1px solid var(--border); border-radius: 8px; padding: 7px 12px; color: var(--fg); font-size: 12px; min-width: 220px; outline: none; }
  .search-input:focus { border-color: var(--green); }
  .filter-pills { display: flex; gap: 6px; flex-wrap: wrap; }
  .pill { padding: 5px 10px; border-radius: 999px; font-size: 11px; border: 1px solid var(--border); background: var(--secondary); color: var(--muted); cursor: pointer; }
  .pill.active { background: var(--green-dim); border-color: var(--green-border); color: var(--green); }
  table { width: 100%; border-collapse: collapse; font-size: 13px; }
  th { text-align: left; font-size: 11px; text-transform: uppercase; letter-spacing: 0.08em; color: var(--muted); padding: 10px 12px; border-bottom: 1px solid var(--border); }
  td { padding: 12px; border-bottom: 1px solid #1c1c20; color: var(--fg); }
  tr.clickable-row { cursor: pointer; }
  tr.clickable-row:hover td { background: rgba(57, 255, 136, 0.04); }
  .empty-state { text-align: center; padding: 36px 16px; color: var(--green); background: var(--green-dim); border: 1px dashed var(--green-border); border-radius: 10px; font-size: 13px; }
`;

function getScoreTheme(score: number): {
  textClass: string;
  badgeClass: string;
  risk: 'high' | 'medium' | 'low';
} {
  if (score >= 0.7) {
    return { textClass: 'score-bad', badgeClass: 'badge-red', risk: 'high' };
  }
  if (score >= 0.4) {
    return { textClass: 'score-warn', badgeClass: 'badge-amber', risk: 'medium' };
  }
  return { textClass: 'score-good', badgeClass: 'badge-green', risk: 'low' };
}

function gradeFromScore(score: number): string {
  if (score <= 0.1) return 'A';
  if (score <= 0.25) return 'B';
  if (score <= 0.45) return 'C';
  return 'D';
}

function getSeverityClasses(sev: string): { badge: string; border: string } {
  const s = sev.toLowerCase();
  if (s === 'critical' || s === 'high' || s === 'error') {
    return { badge: 'badge-red', border: 'sev-error' };
  }
  if (s === 'medium' || s === 'warning') {
    return { badge: 'badge-amber', border: 'sev-warning' };
  }
  return { badge: 'badge-green', border: 'sev-info' };
}

function renderShell(title: string, rightBadge: string, bodyHtml: string, scriptHtml: string): string {
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <style>${SHARED_SHADCN_CSS}</style>
</head>
<body>
  <div class="container">
    <div class="topbar">
      <div class="brand mono"><span class="brand-dot"></span> ${escapeHtml(title)}</div>
      ${rightBadge}
    </div>
    ${bodyHtml}
  </div>
  <script>${scriptHtml}</script>
</body>
</html>`;
}

function renderActionButtons(filePathAttr: string, fixableCount?: number): string {
  if (!filePathAttr) return '';
  const fixLabel =
    fixableCount !== undefined
      ? `⚡ Fix ${fixableCount} Deterministic (0 AI)`
      : '⚡ Fix Deterministic (0 AI)';
  const fixBtn =
    fixableCount === 0
      ? ''
      : `<button class="btn btn-primary mono" onclick="runCommand('fixDeterministic', '${filePathAttr}')">${fixLabel}</button>`;
  return `
    <div class="actions">
      ${fixBtn}
      <button class="btn mono" onclick="runCommand('refactorHotspot', '${filePathAttr}')">✨ Verified AI Refactor</button>
      <button class="btn mono" onclick="runSimple('syncToDashboard')">🔄 Sync to Dashboard</button>
    </div>`;
}

function renderLocalIssueCard(issue: LocalSlopIssue, filePathAttr: string): string {
  const sev = getSeverityClasses(issue.severity);
  const fixBadge = issue.fix ? '<span class="badge mono badge-green">auto-fixable</span>' : '';
  const jumpBtn = filePathAttr
    ? `<button class="link-btn mono" onclick="jumpTo('${filePathAttr}', ${issue.line})">Line ${issue.line}:${issue.column}</button>`
    : `<span class="muted mono">Line ${issue.line}</span>`;
  const searchKey = escapeHtml(`${issue.ruleId} ${issue.message}`.toLowerCase());
  const fixActionBtn = filePathAttr
    ? issue.fix
      ? `<button class="btn btn-primary mono" style="padding:5px 10px;font-size:11px;" onclick="fixIssue('${filePathAttr}', '${escapeHtml(issue.id)}')">⚡ Fix This</button>`
      : `<button class="btn mono" style="padding:5px 10px;font-size:11px;" onclick="aiFixIssue('${filePathAttr}', '${escapeHtml(issue.ruleId)}', ${issue.line}, '${escapeHtml(issue.message)}')">✨ AI Fix</button>`
    : '';

  return `
    <div class="issue-item ${sev.border}" data-sev="${escapeHtml(issue.severity)}" data-text="${searchKey}">
      <div class="issue-header">
        <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
          <span class="badge mono ${sev.badge}">${escapeHtml(issue.ruleId)}</span>
          <span class="badge mono">${escapeHtml(issue.category)}</span>
          ${fixBadge}
          <span class="issue-title">${escapeHtml(issue.message)}</span>
        </div>
        <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;">
          ${jumpBtn}
          ${fixActionBtn}
        </div>
      </div>
      <div class="issue-desc">${escapeHtml(issue.explanation)}</div>
      <div class="issue-fix mono">→ ${escapeHtml(issue.remediationSuggestion)}</div>
    </div>`;
}

function renderAiFindingCard(f: Finding, filePathAttr: string): string {
  const sev = getSeverityClasses(f.severity);
  const startLine = f.lineRange?.start ?? 1;
  let lineLabel = '';
  if (f.lineRange && filePathAttr) {
    lineLabel = `<button class="link-btn mono" onclick="jumpTo('${filePathAttr}', ${f.lineRange.start})">Lines ${f.lineRange.start}-${f.lineRange.end}</button>`;
  } else if (f.lineRange) {
    lineLabel = `<span class="muted mono">Lines ${f.lineRange.start}-${f.lineRange.end}</span>`;
  }
  const aiFixBtn = filePathAttr
    ? `<button class="btn mono" style="padding:5px 10px;font-size:11px;" onclick="aiFixIssue('${filePathAttr}', '${escapeHtml(f.pattern)}', ${startLine}, '${escapeHtml(f.description)}')">✨ AI Fix</button>`
    : '';
  const searchKey = escapeHtml(`${f.pattern} ${f.description}`.toLowerCase());

  return `
    <div class="issue-item ${sev.border}" data-sev="${escapeHtml(f.severity)}" data-text="${searchKey}">
      <div class="issue-header">
        <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
          <span class="badge mono ${sev.badge}">${escapeHtml(f.severity.toUpperCase())}</span>
          <span class="badge mono">Gemini</span>
          <span class="issue-title">${escapeHtml(f.pattern)}</span>
        </div>
        <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;">
          ${lineLabel}
          ${aiFixBtn}
        </div>
      </div>
      <div class="issue-desc">${escapeHtml(f.description)}</div>
      <div class="issue-fix mono">→ ${escapeHtml(f.suggestion)}</div>
    </div>`;
}

export function renderFileDetailsHtml(result: WebviewAnalysisData): string {
  const pct = (result.score * 100).toFixed(0);
  const localIssues = result.localIssues ?? [];
  const aiFindings = result.findings ?? [];
  const fixableCount = localIssues.filter((i) => Boolean(i.fix)).length;
  const metrics = result.localAnalysis?.metrics;
  const grade = result.localAnalysis?.score.grade ?? gradeFromScore(result.score);
  const engineLabel = result.localAnalysis?.engine === 'swc-ast' ? 'SWC AST ENGINE' : 'HYBRID';
  const filePathAttr = escapeHtml(result.filePath || '');

  const cardsHtml = [
    ...localIssues.map((issue) => renderLocalIssueCard(issue, filePathAttr)),
    ...aiFindings.map((finding) => renderAiFindingCard(finding, filePathAttr)),
  ].join('');

  const bodyHtml = `
    <div class="card hero-card">
      <div>
        <div class="mono muted" style="margin-bottom:4px;">FILE AUDIT · ${engineLabel}</div>
        <h1 class="mono">${escapeHtml(result.file)}</h1>
        <div class="score-ring">
          <span class="score-value mono ${getScoreTheme(result.score).textClass}">${pct}%</span>
          <span class="badge mono badge-green">Grade ${escapeHtml(grade)}</span>
          <span class="muted">Slop Index (${localIssues.length + aiFindings.length} total findings)</span>
        </div>
      </div>
      ${renderActionButtons(filePathAttr, fixableCount)}
    </div>

    <div class="grid-4">
      <div class="stat-card"><div class="stat-label mono">AST Issues</div><div class="stat-value mono">${localIssues.length}</div></div>
      <div class="stat-card"><div class="stat-label mono">Auto-Fixable</div><div class="stat-value mono" style="color:var(--green);">${fixableCount}</div></div>
      <div class="stat-card"><div class="stat-label mono">Avg Complexity</div><div class="stat-value mono">${metrics ? metrics.avgCyclomaticComplexity : '—'}</div></div>
      <div class="stat-card"><div class="stat-label mono">Max Nesting</div><div class="stat-value mono">${metrics ? metrics.maxNestingDepth : '—'}</div></div>
    </div>

    <div class="card">
      <div class="toolbar">
        <h2 style="margin:0;">Findings (${localIssues.length + aiFindings.length})</h2>
        <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;">
          <input id="searchBox" class="search-input mono" placeholder="Filter rules or messages..." oninput="filterIssues()" />
          <div class="filter-pills">
            <button class="pill active mono" onclick="setFilter('all', this)">All</button>
            <button class="pill mono" onclick="setFilter('error', this)">Errors</button>
            <button class="pill mono" onclick="setFilter('warning', this)">Warnings</button>
          </div>
        </div>
      </div>
      <div class="issue-list" id="issueList">
        ${cardsHtml || '<div class="empty-state mono">✔ Clean file — zero deterministic or semantic slop detected.</div>'}
      </div>
    </div>`;

  const scriptHtml = `
    const vscode = acquireVsCodeApi();
    let activeSev = 'all';
    function jumpTo(filePath, line) { vscode.postMessage({ type: 'openFile', filePath, line }); }
    function runCommand(command, filePath) { vscode.postMessage({ type: command, filePath }); }
    function runSimple(command) { vscode.postMessage({ type: command }); }
    function fixIssue(filePath, issueId) { vscode.postMessage({ type: 'fixSingleIssue', filePath, issueId }); }
    function aiFixIssue(filePath, pattern, line, description) {
      vscode.postMessage({ type: 'refactorHotspot', filePath, finding: { pattern, line, description } });
    }
    function setFilter(sev, btn) {
      activeSev = sev;
      document.querySelectorAll('.pill').forEach(p => p.classList.remove('active'));
      btn.classList.add('active');
      filterIssues();
    }
    function filterIssues() {
      const q = (document.getElementById('searchBox').value || '').toLowerCase();
      document.querySelectorAll('#issueList .issue-item').forEach(el => {
        const sev = (el.getAttribute('data-sev') || '').toLowerCase();
        const text = el.getAttribute('data-text') || '';
        const matchesSev = activeSev === 'all' ||
          (activeSev === 'error' && (sev === 'error' || sev === 'critical' || sev === 'high')) ||
          (activeSev === 'warning' && (sev === 'warning' || sev === 'medium'));
        el.style.display = matchesSev && (!q || text.includes(q)) ? '' : 'none';
      });
    }`;

  return renderShell(
    'AntiSlop · Code Quality Review',
    `<span class="muted mono">${escapeHtml(result.timestamp.toLocaleString())}</span>`,
    bodyHtml,
    scriptHtml
  );
}

function renderSkillSection(category: string, results: SkillResult[], filePathAttr: string): string {
  const avg = results.reduce((s, r) => s + r.score, 0) / results.length;
  const resultBlocks = results.map((r) => {
    const cards =
      r.findings.length === 0
        ? `<div class="empty-state mono">✔ No issues flagged by ${escapeHtml(r.skillName)}</div>`
        : r.findings.map((f) => renderAiFindingCard(f, filePathAttr)).join('');
    return `
      <div style="margin-bottom:10px;">
        <div class="muted mono" style="margin-bottom:8px;">${escapeHtml(r.skillName)} · ${(r.score * 100).toFixed(0)}%</div>
        ${cards}
      </div>`;
  }).join('');

  return `
    <div class="card">
      <h2>
        <span>${escapeHtml(category)}</span>
        <span class="badge mono ${getScoreTheme(avg).badgeClass}">${(avg * 100).toFixed(0)}%</span>
      </h2>
      <div class="issue-list">${resultBlocks}</div>
    </div>`;
}

export function renderSkillDetailsHtml(
  skillResult: SkillAnalysisResult,
  filePath?: string
): string {
  const pct = (skillResult.overallScore * 100).toFixed(0);
  const totalFindings = skillResult.results.reduce((sum, r) => sum + r.findings.length, 0);
  const filePathAttr = escapeHtml(filePath || '');

  const skillsByCategory = new Map<string, SkillResult[]>();
  for (const r of skillResult.results) {
    const arr = skillsByCategory.get(r.category) || [];
    arr.push(r);
    skillsByCategory.set(r.category, arr);
  }

  let sections = '';
  for (const [category, results] of skillsByCategory) {
    sections += renderSkillSection(category, results, filePathAttr);
  }

  const bodyHtml = `
    <div class="card hero-card">
      <div>
        <div class="mono muted" style="margin-bottom:4px;">SEMANTIC + SKILL AUDIT</div>
        <h1 class="mono">${escapeHtml(skillResult.fileName)}</h1>
        <div class="score-ring">
          <span class="score-value mono ${getScoreTheme(skillResult.overallScore).textClass}">${pct}%</span>
          <span class="muted">${skillResult.results.length} skill(s) · ${totalFindings} finding(s)</span>
        </div>
      </div>
      ${renderActionButtons(filePathAttr)}
    </div>
    ${sections}`;

  const scriptHtml = `
    const vscode = acquireVsCodeApi();
    function jumpTo(filePath, line) { vscode.postMessage({ type: 'openFile', filePath, line }); }
    function runCommand(command, filePath) { vscode.postMessage({ type: command, filePath }); }
    function runSimple(command) { vscode.postMessage({ type: command }); }
    function aiFixIssue(filePath, pattern, line, description) {
      vscode.postMessage({ type: 'refactorHotspot', filePath, finding: { pattern, line, description } });
    }`;

  return renderShell(
    'AntiSlop · Skill Audit',
    `<span class="muted mono">${escapeHtml(skillResult.timestamp.toLocaleString())}</span>`,
    bodyHtml,
    scriptHtml
  );
}

function renderWorkspaceRow(r: WebviewAnalysisData): string {
  const pct = (r.score * 100).toFixed(0);
  const { risk, badgeClass: badgeCls } = getScoreTheme(r.score);
  const issueCount = (r.findings?.length ?? 0) + (r.localIssues?.length ?? 0);
  const fixCount = r.localIssues?.filter((i) => Boolean(i.fix)).length ?? 0;
  const fp = escapeHtml(r.filePath || '');
  const onClickAttr = fp ? `onclick="openDetails('${fp}')"` : '';
  const fixCellBtn =
    fp && fixCount > 0
      ? `<button class="btn btn-primary mono" style="padding:4px 8px;font-size:11px;" onclick="event.stopPropagation(); fixFile('${fp}')">⚡ Fix (${fixCount})</button>`
      : fp && issueCount > 0
        ? `<button class="btn mono" style="padding:4px 8px;font-size:11px;" onclick="event.stopPropagation(); openDetails('${fp}')">Review & Fix</button>`
        : `<span class="muted mono">Clean</span>`;

  return `
    <tr class="clickable-row" data-risk="${risk}" data-name="${escapeHtml(r.file.toLowerCase())}" ${onClickAttr}>
      <td class="mono">
        <div style="font-weight:600;">${escapeHtml(r.file)}</div>
        <div class="muted" style="font-size:11px;">${fp}</div>
      </td>
      <td><span class="badge mono ${badgeCls}">${pct}%</span></td>
      <td class="mono">${issueCount}</td>
      <td class="mono" style="color:var(--green);">${fixCount}</td>
      <td>${fixCellBtn}</td>
      <td class="muted mono">${escapeHtml(r.timestamp.toLocaleTimeString())}</td>
    </tr>`;
}

export function renderWorkspaceReportHtml(results: WebviewAnalysisData[]): string {
  const avgScore =
    results.length > 0
      ? results.reduce((sum, r) => sum + r.score, 0) / results.length
      : 0;
  const highRisk = results.filter((r) => r.score >= 0.7).length;
  const mediumRisk = results.filter((r) => r.score >= 0.4 && r.score < 0.7).length;
  const lowRisk = results.filter((r) => r.score < 0.4).length;
  const totalFixable = results.reduce(
    (sum, r) => sum + (r.localIssues?.filter((i) => Boolean(i.fix)).length ?? 0),
    0
  );

  const rows = [...results]
    .sort((a, b) => b.score - a.score)
    .map(renderWorkspaceRow)
    .join('');

  const tableHtml =
    results.length === 0
      ? '<div class="empty-state mono">No files analyzed yet. Run "Anti-Slop: Analyze Current File" or "Analyze Entire Workspace".</div>'
      : `<table>
          <thead><tr><th>File</th><th>Slop Index</th><th>Issues</th><th>Fixable</th><th>Actions</th><th>Analyzed</th></tr></thead>
          <tbody id="reportBody">${rows}</tbody>
        </table>`;

  const fixAllBtn =
    totalFixable > 0
      ? `<button class="btn btn-primary mono" onclick="fixWorkspaceAll()">⚡ Fix All ${totalFixable} Deterministic</button>`
      : '';

  const bodyHtml = `
    <div class="card hero-card">
      <div>
        <div class="mono muted" style="margin-bottom:4px;">WORKSPACE AUDIT REPORT</div>
        <h1 class="mono">${results.length} file(s) scanned</h1>
        <div class="muted mono">Click any file row to inspect findings and apply fixes directly inside VS Code.</div>
      </div>
      <div class="actions">
        ${fixAllBtn}
        <button class="btn mono" onclick="syncToDashboard()">🔄 Sync to Dashboard</button>
      </div>
    </div>
    <div class="grid-4">
      <div class="stat-card"><div class="stat-label mono">Avg Slop Index</div><div class="stat-value mono ${getScoreTheme(avgScore).textClass}">${(avgScore * 100).toFixed(0)}%</div></div>
      <div class="stat-card"><div class="stat-label mono">High Risk (≥70%)</div><div class="stat-value mono" style="color:var(--red);">${highRisk}</div></div>
      <div class="stat-card"><div class="stat-label mono">Medium Risk</div><div class="stat-value mono" style="color:var(--amber);">${mediumRisk}</div></div>
      <div class="stat-card"><div class="stat-label mono">Clean / Fixable</div><div class="stat-value mono" style="color:var(--green);">${lowRisk} <span class="muted" style="font-size:13px;">(${totalFixable} fixable)</span></div></div>
    </div>
    <div class="card">
      <div class="toolbar">
        <h2 style="margin:0;">File Analysis Results</h2>
        <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;">
          <input id="fileFilter" class="search-input mono" placeholder="Search files..." oninput="filterRows()" />
          <div class="filter-pills">
            <button class="pill active mono" onclick="setRisk('all', this)">All</button>
            <button class="pill mono" onclick="setRisk('high', this)">High</button>
            <button class="pill mono" onclick="setRisk('medium', this)">Medium</button>
            <button class="pill mono" onclick="setRisk('low', this)">Low</button>
          </div>
        </div>
      </div>
      ${tableHtml}
    </div>`;

  const scriptHtml = `
    const vscode = acquireVsCodeApi();
    let activeRisk = 'all';
    function openFile(filePath) { vscode.postMessage({ type: 'openFile', filePath, line: 1 }); }
    function openDetails(filePath) { vscode.postMessage({ type: 'openDetails', filePath }); }
    function fixFile(filePath) { vscode.postMessage({ type: 'fixDeterministic', filePath }); }
    function fixWorkspaceAll() { vscode.postMessage({ type: 'fixWorkspaceAll' }); }
    function syncToDashboard() { vscode.postMessage({ type: 'syncToDashboard' }); }
    function setRisk(risk, btn) {
      activeRisk = risk;
      document.querySelectorAll('.pill').forEach(p => p.classList.remove('active'));
      btn.classList.add('active');
      filterRows();
    }
    function filterRows() {
      const q = (document.getElementById('fileFilter').value || '').toLowerCase();
      document.querySelectorAll('#reportBody tr').forEach(row => {
        const risk = row.getAttribute('data-risk');
        const name = row.getAttribute('data-name') || '';
        const show = (activeRisk === 'all' || risk === activeRisk) && (!q || name.includes(q));
        row.style.display = show ? '' : 'none';
      });
    }`;

  return renderShell(
    'AntiSlop · Workspace Quality Report',
    `<span class="badge mono badge-green">${results.length} file(s) scanned</span>`,
    bodyHtml,
    scriptHtml
  );
}
