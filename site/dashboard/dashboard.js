// cadrs Issue Control: reads netrondev/cadrs from GitHub's REST API in the browser and draws it.
'use strict';
const API = 'https://api.github.com/repos/netrondev/cadrs';
const TOKEN_KEY = 'cadrs-dashboard-token', DATA_KEY = 'cadrs-dashboard-data', FILTER_KEY = 'cadrs-filter';
// Without a token GitHub allows 60 requests an hour for the visitor's address.
const EVERY = { token: 60e3, open: 15 * 60e3 };
// A refresh without a token: four lists, then at most this many runs' jobs.
const OPEN_JOB_RUNS = 8, OPEN_RESERVE = 4;
const COMPLETED_RUNS = 8, MERGED = 8;

const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
// Only GitHub's own pages are linked, whatever a response says.
const link = u => (typeof u === 'string' && u.startsWith('https://github.com/') ? esc(u) : '#');
const ago = t => {
  if (!t) return '';
  const s = Math.max(0, (Date.now() - new Date(t)) / 1000);
  if (s < 90) return Math.round(s) + ' s';
  if (s < 5400) return Math.round(s / 60) + ' min';
  if (s < 172800) return (s / 3600).toFixed(1) + ' h';
  return Math.round(s / 86400) + ' d';
};
const clock = t => new Date(t).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
const pill = (txt, cls = '') => `<span class="pill ${cls}">${esc(txt)}</span>`;

// Storage throws in a private window or when full; the page works without it.
function read(store, key) { try { return JSON.parse(store.getItem(key)); } catch (_) { return null; } }
function write(store, key, value) { try { store.setItem(key, JSON.stringify(value)); } catch (_) {} }
function getToken() { try { return localStorage.getItem(TOKEN_KEY) || ''; } catch (_) { return ''; } }

let token = getToken();
let D = read(sessionStorage, DATA_KEY);
let mode = (() => { try { return localStorage.getItem(FILTER_KEY) || 'active'; } catch (_) { return 'active'; } })();
let quota = null, problem = null, nextAt = 0, busy = false;

class Limited extends Error {
  constructor(reset) { super('rate limit'); this.reset = reset; }
}

// One GET, conditional on the ETag of the answer kept in sessionStorage; `pick` keeps what the page uses.
async function gh(path, pick) {
  if (quota && quota.remaining === 0 && quota.reset > Date.now()) throw new Limited(quota.reset);
  const key = 'gh:' + path, hit = read(sessionStorage, key);
  const headers = { Accept: 'application/vnd.github+json' };
  if (token) headers.Authorization = 'Bearer ' + token;
  if (hit) headers['If-None-Match'] = hit.etag;
  const r = await fetch(API + path, { headers, cache: 'no-store' });
  const left = r.headers.get('x-ratelimit-remaining');
  if (left !== null) quota = { remaining: +left, limit: +r.headers.get('x-ratelimit-limit'), reset: r.headers.get('x-ratelimit-reset') * 1000 };
  if (r.status === 304 && hit) return hit.data;
  if ((r.status === 403 || r.status === 429) && left === '0') throw new Limited(quota.reset);
  if (r.status === 401) throw new Error('GitHub refused the token');
  if (!r.ok) throw new Error('GitHub answered ' + r.status + ' for ' + path.split('?')[0]);
  const data = pick(await r.json()), etag = r.headers.get('etag');
  if (etag) write(sessionStorage, key, { etag, data });
  return data;
}

const labels = x => (x.labels || []).map(l => (typeof l === 'string' ? l : l.name));
// The issues a pull request names: its branch, its title, the closing words of its body.
function refers(p) {
  const found = new Set();
  const add = (text, re) => { for (const m of String(text || '').matchAll(re)) found.add(+m[1]); };
  add(p.head && p.head.ref, /issue-(\d+)/gi);
  add(p.title, /issue\s+#?(\d+)/gi);
  add(p.body, /(?:fix(?:e[sd])?|close[sd]?|resolve[sd]?|part of|continues)\s+#(\d+)/gi);
  return [...found];
}
const pickIssues = list => list.filter(i => !i.pull_request).map(i => ({
  n: i.number, title: i.title, author: i.user && i.user.login, labels: labels(i), url: i.html_url, created: i.created_at }));
const pickPulls = list => list.map(p => ({
  n: p.number, title: p.title, author: p.user && p.user.login, draft: !!p.draft, branch: p.head && p.head.ref, sha: p.head && p.head.sha,
  labels: labels(p), url: p.html_url, updated: p.updated_at, issues: refers(p),
  session: (/https:\/\/claude\.ai\/code\/(session_[A-Za-z0-9]+)/.exec(p.body || '') || [])[1] || null }));
const pickMerged = list => list.filter(p => p.merged_at).sort((a, b) => b.merged_at.localeCompare(a.merged_at)).slice(0, MERGED)
  .map(p => ({ n: p.number, title: p.title, merged: p.merged_at, url: p.html_url, author: p.user && p.user.login }));
const pickRuns = body => body.workflow_runs.map(r => ({
  id: r.id, name: r.name, branch: r.head_branch, sha: r.head_sha, event: r.event, status: r.status, conclusion: r.conclusion,
  created: r.created_at, url: r.html_url }));
const pickJobs = body => body.jobs.filter(j => j.conclusion !== 'skipped').map(j => ({
  name: j.name, status: j.status, conclusion: j.conclusion, runner: j.runner_name, labels: j.labels || [],
  started: j.started_at, completed: j.completed_at }));
const jobsOf = run => gh(`/actions/runs/${run.id}/jobs?per_page=100`, pickJobs);

async function collect() {
  const [issues, pulls, runs, merged] = await Promise.all([
    gh('/issues?state=open&per_page=100', pickIssues),
    gh('/pulls?state=open&per_page=100', pickPulls),
    gh('/actions/runs?per_page=100', pickRuns),
    gh('/pulls?state=closed&sort=updated&direction=desc&per_page=30', pickMerged),
  ]);
  const active = runs.filter(r => r.status !== 'completed')
    .sort((a, b) => (a.status === 'in_progress' ? 0 : 1) - (b.status === 'in_progress' ? 0 : 1) || a.created.localeCompare(b.created));
  const affordable = token ? active.length : Math.max(0, Math.min(OPEN_JOB_RUNS, (quota ? quota.remaining : 0) - OPEN_RESERVE));
  const seen = [];
  await Promise.all(active.map(async (run, i) => {
    run.jobs = i < affordable ? await jobsOf(run) : null;
    if (run.jobs) seen.push(...run.jobs.map(j => ({ ...j, run })));
  }));
  if (token) {
    await Promise.all(runs.filter(r => r.status === 'completed').slice(0, COMPLETED_RUNS).map(async run => {
      // A completed run's jobs no longer change: one request a session.
      const key = 'jobs:' + run.id, jobs = read(sessionStorage, key) || await jobsOf(run);
      write(sessionStorage, key, jobs);
      seen.push(...jobs.map(j => ({ ...j, run })));
    }));
  }
  const runners = {};
  for (const j of seen) {
    if (!j.runner) continue;
    const r = runners[j.runner] ||= { name: j.runner, labels: j.labels, busy: null, last: null };
    if (j.status === 'in_progress') r.busy = { job: j.name, run: j.run.name, branch: j.run.branch, started: j.started };
    else if (j.completed && (!r.last || j.completed > r.last)) r.last = j.completed;
  }
  for (const p of pulls) {
    p.ci = runs.find(r => r.name === 'CI' && r.sha === p.sha) || runs.find(r => r.name === 'CI' && r.branch === p.branch) || null;
  }
  for (const i of issues) {
    i.prs = pulls.filter(p => p.issues.includes(i.n)).map(p => p.n);
    i.session = agent(i, pulls);
  }
  return { generated: new Date().toISOString(), full: !!token, issues, pulls, runs: active, runners: Object.values(runners), merged };
}

// Claude's sessions can't be read from a page: an issue's agent is what its pull request and labels say.
function agent(issue, pulls) {
  const mine = pulls.filter(p => p.issues.includes(issue.n));
  const pr = mine.find(p => p.session);
  if (pr) return { id: pr.session, pr: pr.n, bucket: pr.draft && !pr.labels.includes('needs-look') ? 'working' : 'review_ready' };
  const claim = issue.labels.find(l => l.startsWith('claimed:'));
  if (!claim) return null;
  const draft = mine.find(p => p.draft && !p.labels.includes('needs-look'));
  return draft || !mine.length ? { id: null, claim, pr: draft && draft.n, bucket: 'working' } : null;
}

function ciPill(ci) {
  if (!ci) return pill('no CI run');
  if (ci.status === 'completed') return `<a href="${link(ci.url)}">${pill('CI ' + (ci.conclusion || 'done'), ci.conclusion === 'success' ? 'good' : ci.conclusion === 'cancelled' ? '' : 'bad')}</a>`;
  if (ci.status === 'in_progress') return `<a href="${link(ci.url)}">${pill('CI running ' + ago(ci.created), 'accent')}</a>`;
  return `<a href="${link(ci.url)}">${pill('CI waiting ' + ago(ci.created), 'warn')}</a>`;
}
const sessPill = s => (s.bucket === 'working' ? pill('working', 'accent') : pill('done, review', 'good'));
const prPills = p => (p.draft ? pill('draft') : pill('ready', 'good')) + (p.labels.includes('needs-look') ? pill('needs your look', 'warn') : '') + ciPill(p.ci);
const stage = i => (i.session || i.prs.length ? 'active' : 'idle');

function renderStamp() {
  const parts = [];
  if (D) parts.push(`Data from <b>${clock(D.generated)}</b> (${ago(D.generated)} ago)`);
  else if (!problem) parts.push('Loading…');
  if (quota) parts.push(`<span class="${quota.remaining ? '' : 'failed'}">${quota.remaining} of ${quota.limit} requests left${quota.remaining < 10 ? ', more at ' + clock(quota.reset) : ''}</span>`);
  if (busy) parts.push('refreshing…');
  else if (nextAt) parts.push(`next refresh ${clock(nextAt)}`);
  if (problem) parts.push(`<span class="failed">${esc(problem)}</span>`);
  $('stamp').innerHTML = parts.join(' · ');
  $('refresh').disabled = busy;
  $('token-summary').textContent = token ? 'GitHub token in use' : 'Use a GitHub token';
  $('token-forget').hidden = !token;
}

function render() {
  renderStamp();
  if (!D) return;
  const d = D, pm = Object.fromEntries(d.pulls.map(p => [p.n, p]));
  const jobs = d.runs.flatMap(r => (r.jobs || []).map(j => ({ ...j, run: r })));
  const waiting = jobs.filter(j => j.status !== 'in_progress' && j.status !== 'completed'), running = jobs.filter(j => j.status === 'in_progress');
  const self = d.runners.filter(r => r.labels.includes('self-hosted'));
  const working = new Set(d.issues.filter(i => i.session && i.session.bucket === 'working').map(i => i.session.id || 'issue ' + i.n));
  d.pulls.filter(p => p.session && p.draft && !p.labels.includes('needs-look')).forEach(p => working.add(p.session));
  const noAgent = d.issues.filter(i => stage(i) === 'idle').length;
  const oldest = waiting.map(j => j.run.created).sort()[0];
  const unread = d.runs.filter(r => !r.jobs).length;
  $('tiles').innerHTML = [
    [d.issues.length, 'open issues', ''], [noAgent, 'issues with no agent or PR', noAgent ? 'warn' : 'good'],
    [working.size, 'agents working', 'accent'], [d.pulls.length, 'open pull requests', ''],
    [waiting.length + (unread ? '+' : ''), 'CI jobs waiting' + (oldest ? ' · oldest ' + ago(oldest) : ''), waiting.length ? 'warn' : 'good'],
    [running.length + (unread ? '+' : ''), 'CI jobs running', 'accent'],
    [self.filter(r => r.busy).length + ' / ' + self.length, 'self-hosted runners busy', self.length && self.every(r => r.busy) ? 'warn' : ''],
  ].map(([v, k, c]) => `<div class="tile ${c}"><div class="v">${esc(v)}</div><div class="k">${esc(k)}</div></div>`).join('');
  $('filter').innerHTML = [['active', 'In progress'], ['idle', 'No agent'], ['all', 'All']].map(([k, l]) =>
    `<button type="button" data-k="${k}" aria-pressed="${mode === k}">${l} (${k === 'all' ? d.issues.length : d.issues.filter(i => stage(i) === k).length})</button>`).join('');
  $('issues').innerHTML = d.issues.filter(i => mode === 'all' || stage(i) === mode).map(i => {
    const s = i.session, prs = i.prs.map(n => pm[n]).filter(Boolean);
    const who = !s ? '<span class="none">none</span>'
      : s.id ? `<div class="line">${sessPill(s)}<a href="https://claude.ai/code/${esc(s.id)}">open session</a></div><div class="sub">from pull request #${esc(s.pr)}</div>`
      : `<div class="line">${sessPill(s)}</div><div class="sub">${esc(s.claim)}, ${s.pr ? 'no session link in #' + esc(s.pr) : 'no pull request yet'}</div>`;
    return `<div class="row pipe"><div class="cell"><div class="line"><a class="num" href="${link(i.url)}">#${esc(i.n)}</a><span class="t">${esc(i.title)}</span></div>
      <div class="sub">${esc(i.author)} · opened ${ago(i.created)} ago${i.labels.length ? ' · ' + i.labels.map(l => pill(l, l === 'waiting' ? 'warn' : '')).join(' ') : ''}</div></div>
      <div class="cell" data-l="Agent">${who}</div>
      <div class="cell" data-l="Pull request · CI">${prs.length ? prs.map(p => `<div class="line"><a class="num" href="${link(p.url)}">#${esc(p.n)}</a>${prPills(p)}</div><div class="sub">${esc(p.author)}</div>`).join('') : '<span class="none">none yet</span>'}</div></div>`;
  }).join('') || '<div class="empty">Nothing in this view.</div>';
  $('qsum').textContent = `${running.length} running · ${waiting.length} waiting` + (unread ? ` · ${unread} runs' jobs not loaded` : '');
  $('runs').innerHTML = d.runs.map(r => `<div class="row run"><div class="cell"><div class="line"><a class="t" href="${link(r.url)}">${esc(r.name)}</a><span class="mono">${esc(r.branch)}</span></div></div>
    <div class="wait">${r.status === 'in_progress' ? pill('running', 'accent') : pill('waiting', 'warn')} ${ago(r.created)}</div>
    <div class="jobs">${!r.jobs ? '<div class="sub">jobs not loaded: a GitHub token loads every run’s</div>' : r.jobs.map(j => {
      const c = j.status === 'completed' ? (j.conclusion === 'success' ? 'good' : 'bad') : j.status === 'in_progress' ? 'accent' : 'warn';
      const what = j.status === 'completed' ? esc(j.conclusion) : j.status === 'in_progress' ? 'on ' + esc(j.runner || 'a runner') + ' for ' + ago(j.started)
        : 'waiting for ' + esc(j.labels.includes('self-hosted') ? 'a self-hosted runner' : j.labels.join(', ') || 'a runner');
      return `<div class="job"><span class="dot ${c}"></span><span>${esc(j.name)}</span><span class="sub">${what}</span></div>`;
    }).join('') || '<div class="sub">no jobs started yet</div>'}</div></div>`).join('') || '<div class="empty">No CI runs waiting or running.</div>';
  const hostedBusy = d.runners.filter(r => !r.labels.includes('self-hosted') && r.busy);
  $('rsum').textContent = `${self.length} self-hosted seen`;
  $('runners').innerHTML = [...self, ...hostedBusy].map(r => `<div class="row"><div class="line"><span class="dot ${r.busy ? 'accent' : 'good'}"></span><span class="t mono">${esc(r.name)}</span>${r.busy ? pill('busy', 'accent') : pill('idle', 'good')}<span class="sub">${esc(r.labels.join(' · '))}</span></div>
    <div class="sub">${r.busy ? `${esc(r.busy.job)} · ${esc(r.busy.run)} on ${esc(r.busy.branch)} · ${ago(r.busy.started)}` : 'last job finished ' + ago(r.last) + ' ago'}</div></div>`).join('')
    || `<div class="empty">${d.full ? 'No runner has taken a job recently.' : 'No runner is on a job now. A GitHub token also shows the idle ones.'}</div>`;
  $('merged').innerHTML = d.merged.map(m => `<div class="row"><div class="line"><a class="num" href="${link(m.url)}">#${esc(m.n)}</a><span>${esc(m.title)}</span></div><div class="sub">${esc(m.author)} · ${ago(m.merged)} ago</div></div>`).join('') || '<div class="empty">Nothing merged lately.</div>';
  const shown = new Set(d.issues.filter(i => i.session).flatMap(i => i.prs));
  $('pulls').innerHTML = d.pulls.filter(p => !shown.has(p.n)).map(p => `<div class="row"><div class="line"><a class="num" href="${link(p.url)}">#${esc(p.n)}</a><span class="t">${esc(p.title)}</span></div>
    <div class="line">${prPills(p)}${p.session ? `<a href="https://claude.ai/code/${esc(p.session)}">open session</a>` : ''}<span class="sub">${esc(p.author)} · ${esc(p.branch)} · updated ${ago(p.updated)} ago</span></div></div>`).join('') || '<div class="empty">None.</div>';
}

async function refresh() {
  if (busy) return;
  busy = true;
  renderStamp();
  let wait = token ? EVERY.token : EVERY.open;
  try {
    D = await collect();
    write(sessionStorage, DATA_KEY, D);
    problem = null;
  } catch (e) {
    if (e instanceof Limited) {
      problem = `GitHub's request limit is used up until ${clock(e.reset)}` + (D ? '; showing the last data' : '') + (token ? '' : '. A GitHub token raises it.');
      wait = Math.max(wait, e.reset - Date.now() + 5000);
    } else {
      problem = e.message === 'Failed to fetch' ? 'GitHub could not be reached' : e.message;
    }
  }
  busy = false;
  nextAt = Date.now() + wait;
  render();
}

$('filter').addEventListener('click', e => {
  const k = e.target.dataset && e.target.dataset.k;
  if (!k) return;
  mode = k;
  try { localStorage.setItem(FILTER_KEY, k); } catch (_) {}
  render();
});
$('refresh').addEventListener('click', refresh);
function setToken(value) {
  token = value;
  try { value ? localStorage.setItem(TOKEN_KEY, value) : localStorage.removeItem(TOKEN_KEY); } catch (_) {}
  // The limit counted so far was the other identity's.
  quota = null;
  $('token-input').value = '';
  $('token').open = false;
  refresh();
}
$('token-form').addEventListener('submit', e => { e.preventDefault(); const v = $('token-input').value.trim(); if (v) setToken(v); });
$('token-forget').addEventListener('click', () => setToken(''));

render();
// Data kept from before a reload is shown at once and fetched again only when it is due.
const age = D ? Date.now() - new Date(D.generated) : Infinity;
if (age >= (token ? EVERY.token : EVERY.open)) refresh();
else { nextAt = Date.now() + (token ? EVERY.token : EVERY.open) - age; renderStamp(); }
setInterval(() => { if (!busy && !document.hidden && Date.now() >= nextAt) refresh(); else if (D) render(); }, 20000);
document.addEventListener('visibilitychange', () => { if (!busy && !document.hidden && nextAt && Date.now() >= nextAt) refresh(); });
