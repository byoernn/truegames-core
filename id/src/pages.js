// HTML der Seiten. Kein Inline-Skript und kein Inline-Stil (CSP), alles aus /id.css und /id.js.
import { tr } from './texts.js';

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export const CSP = "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; connect-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'";

export function page(lang, title, body, { script = false } = {}) {
  return `<!doctype html>
<html lang="${lang}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="referrer" content="same-origin"><title>${esc(title)}</title><link rel="stylesheet" href="/id.css?v=${assetV()}"></head>
<body><main>${body}
<footer><a href="/datenschutz">${esc(tr(lang, 'privacy'))}</a></footer></main>${script ? `<script type="module" src="/id.js?v=${assetV()}"></script>` : ''}</body></html>`;
}

export function loginPage(lang, { providers, flow, error, current = null }) {
  // Mit Sitzung: Wege, die das angemeldete Konto schon nutzt, stehen nicht noch einmal da.
  const used = new Set(current?.providers || []);
  const btns = providers.filter((p) => !used.has(p.name)).map((p) => `<a class="btn" href="/start/${p.name}?f=${encodeURIComponent(flow)}">${esc(tr(lang, 'with', { name: p.label }))}</a>`).join('');
  return page(lang, tr(lang, 'title'), `
<h1>${esc(tr(lang, 'title'))}</h1>
<p>${esc(tr(lang, 'intro'))}</p>
${error ? `<p class="error" role="alert">${esc(error)}</p>` : ''}
${current ? `<form method="post" action="/login/continue" class="stack"><input type="hidden" name="csrf" value="${esc(current.csrf)}"><input type="hidden" name="f" value="${esc(flow)}">
<button class="btn primary" type="submit">${esc(current.name ? tr(lang, 'continueAs', { name: current.name }) : tr(lang, 'continueSame'))}</button></form>
<p class="muted">${esc(tr(lang, current.hasPasskey && !btns ? 'otherAccount' : 'otherWay'))}</p>` : ''}
<div class="stack" data-flow="${esc(flow)}" id="flow">
  ${current?.hasPasskey ? '' : `<button class="btn ${current ? '' : 'primary'}" type="button" data-passkey="login">${esc(tr(lang, 'passkey'))}</button>`}
  ${btns}
  ${current?.hasPasskey && !btns ? '' : `<p class="sep"><span>${esc(tr(lang, 'or'))}</span></p>`}
  <button class="btn" type="button" data-passkey="register">${esc(tr(lang, 'passkeyNew'))}</button>
  <p class="error" role="alert" id="pk-error" hidden data-cancel="${esc(tr(lang, 'passkeyCancel'))}" data-exists="${esc(tr(lang, 'passkeyExists'))}" data-server="${esc(tr(lang, 'passkeyServer'))}" data-noplatform="${esc(tr(lang, 'passkeyNoPlatform'))}" data-nowebauthn="${esc(tr(lang, 'passkeyNoWebAuthn'))}">${esc(tr(lang, 'passkeyFail'))}</p>
<p class="muted" id="pk-hint" hidden>${esc(tr(lang, 'passkeyHintAndroid'))}</p>
</div>
<p class="muted">${esc(tr(lang, 'privacyShort'))}</p>`, { script: true });
}

export function accountPage(lang, { summary, providers, flow, csrf, error, ok, fresh = true }) {
  // Datum nach Doku-Standard: TT.MM.JJJJ (Deutsch), sonst JJJJ-MM-TT
  const d = (ms) => { const [y, m, dd] = new Date(ms).toISOString().slice(0, 10).split('-'); return lang === 'de' ? `${dd}.${m}.${y}` : `${y}-${m}-${dd}`; };
  const sec = summary.security;
  const total = summary.logins.length + summary.passkeys.length;
  const factor = summary.passkeys.length > 0 || sec.totp;
  // Formular mit einem Knopf; confirm: Rückfrage vor dem Absenden
  const form = (action, label, { extra = '', cls = 'btn', confirm = '' } = {}) => `<form method="post" action="${action}"${confirm ? ` data-confirm="${esc(confirm)}"` : ''}><input type="hidden" name="csrf" value="${esc(csrf)}">${extra}<button class="${cls}" type="submit">${esc(label)}</button></form>`;
  const removeBtn = (action, field, value, what) => (total > 1 ? form(action, tr(lang, 'remove'), { extra: `<input type="hidden" name="${field}" value="${esc(value)}">`, cls: 'btn danger small', confirm: tr(lang, 'removeConfirm', { what }) }) : '');
  const item = (title, sub, action = '') => `<li class="item"><div><strong>${esc(title)}</strong><span class="muted">${esc(sub)}</span></div>${action}</li>`;
  const card = (title, status, body, cls = '') => `<section class="card ${cls}"><h2>${esc(title)}</h2>${status ? `<p class="status">${status}</p>` : ''}${body}</section>`;
  const on = (yes, text) => `<span class="dot ${yes ? 'on' : 'off'}" aria-hidden="true"></span>${esc(text)}`;

  const logins = summary.logins.map((l) => item(providerLabel(l.provider), tr(lang, 'since', { date: d(l.added) }), removeBtn('/konto/remove-login', 'login', l.login, providerLabel(l.provider)))).join('');
  const add = providers.filter((p) => !summary.logins.some((l) => l.provider === p.name))
    .map((p) => `<a class="btn" href="/start/${p.name}?f=${encodeURIComponent(flow)}">${esc(tr(lang, 'connect', { name: p.label }))}</a>`).join('');
  const keys = summary.passkeys.map((k) => item(tr(lang, 'passkey1'), tr(lang, 'since', { date: d(k.added) }), removeBtn('/konto/remove-passkey', 'cred', k.credId, tr(lang, 'passkey1')))).join('');

  return page(lang, tr(lang, 'account'), `
<h1>${esc(tr(lang, 'account'))}</h1>
<p class="muted">${esc(tr(lang, 'created', { date: d(summary.created) }))}</p>
${error ? `<p class="note error" role="alert">${esc(error)}</p>` : ''}${ok ? `<p class="note ok" role="status">${esc(ok)}</p>` : ''}
${fresh ? '' : `<p class="note">${esc(tr(lang, 'confirmHint'))}</p>`}
${card(tr(lang, 'username'), '', `<form method="post" action="/konto/name" class="stack"><input type="hidden" name="csrf" value="${esc(csrf)}">
<label>${esc(tr(lang, 'usernameHint'))}<input name="name" maxlength="16" autocomplete="nickname" value="${esc(summary.name || '')}"></label>
<div class="actions"><button class="btn" type="submit">${esc(tr(lang, 'save'))}</button></div></form>`)}
${card(tr(lang, 'logins'), '', `${total < 2 ? `<p class="warn">${esc(tr(lang, 'lastWarn'))}</p>` : ''}<ul class="items">${logins}</ul>${add ? `<div class="actions">${add}</div>` : ''}`)}
${card(tr(lang, 'passkeys'), on(summary.passkeys.length > 0, summary.passkeys.length ? tr(lang, 'pkCount', { n: summary.passkeys.length }) : tr(lang, 'pkNone')),
  `<p class="muted">${esc(tr(lang, 'pkExplain'))}</p>${keys ? `<ul class="items">${keys}</ul>` : ''}
<div class="actions" data-flow="${esc(flow)}" id="flow"><button class="btn primary" type="button" data-passkey="add">${esc(tr(lang, 'passkeyAdd'))}</button></div>
<p class="error" role="alert" id="pk-error" hidden data-cancel="${esc(tr(lang, 'passkeyAddCancel'))}" data-exists="${esc(tr(lang, 'passkeyExists'))}" data-server="${esc(tr(lang, 'passkeyServer'))}" data-noplatform="${esc(tr(lang, 'passkeyNoPlatform'))}" data-nowebauthn="${esc(tr(lang, 'passkeyNoWebAuthn'))}">${esc(tr(lang, 'passkeyFail'))}</p>
<p class="muted" id="pk-hint" hidden>${esc(tr(lang, 'passkeyHintAndroid'))}</p>`)}
${card(tr(lang, 'totpCard'), on(sec.totp, sec.totp ? tr(lang, 'totpStatusOn', { date: d(sec.totpAdded) }) : tr(lang, 'totpStatusOff')),
  `<p class="muted">${esc(tr(lang, 'totpExplain'))}</p><div class="actions">${sec.totp
    ? form('/konto/totp-remove', tr(lang, 'remove'), { cls: 'btn danger', confirm: tr(lang, 'removeConfirm', { what: tr(lang, 'totpCard') }) })
    : form('/konto/totp-start', tr(lang, 'totpSetup'), { cls: 'btn primary' })}</div>`)}
${card(tr(lang, 'require2Title'), on(factor && sec.require2, factor ? tr(lang, sec.require2 ? 'statusOn' : 'statusOff') : tr(lang, 'statusOff')),
  factor
    ? `<p class="muted">${esc(tr(lang, 'require2Explain'))}</p><div class="actions">${form('/konto/require2', tr(lang, sec.require2 ? 'turnOff' : 'turnOn'), { extra: `<input type="hidden" name="on" value="${sec.require2 ? '0' : '1'}">` })}</div>`
    : `<p class="muted">${esc(tr(lang, 'require2NeedShort'))}</p>`)}
${factor ? card(tr(lang, 'recoveryTitle'), on(sec.recoveryLeft > 0, tr(lang, 'recoveryStatus', { n: sec.recoveryLeft })),
  `<p class="muted">${esc(tr(lang, 'recoveryExplain'))}</p><div class="actions">${form('/konto/recovery-new', tr(lang, 'recoveryNew'), { confirm: sec.recoveryLeft ? tr(lang, 'recoveryNewConfirm') : '' })}</div>`) : ''}
${card(tr(lang, 'sessionTitle'), '', `<div class="actions">${form('/konto/logout', tr(lang, 'logout'))}${form('/konto/logout-all', tr(lang, 'logoutAll'))}</div>`)}
${card(tr(lang, 'delete'), '', `<p class="muted">${esc(tr(lang, 'deleteExplain'))}</p>
<div class="actions">${form('/konto/delete', tr(lang, 'delete'), { cls: 'btn danger', confirm: tr(lang, 'deleteConfirm') })}</div>`, 'danger-zone')}`, { script: true });
}

/** Felder für Code-Eingabe und Passkey-Knopf (zweiter Schritt und Bestätigung). */
function factorBlock(lang, { passkeys, codes, mode, csrf = '', action, error }) {
  return `${error ? `<p class="error" role="alert">${esc(error)}</p>` : ''}
${passkeys ? `<div class="stack" id="flow" data-flow=""><button class="btn primary" type="button" data-passkey="${mode}">${esc(tr(lang, 'passkeyUse'))}</button></div>
<p class="error" role="alert" id="pk-error" hidden data-cancel="${esc(tr(lang, 'passkeyCancel2'))}" data-exists="${esc(tr(lang, 'passkeyExists'))}" data-server="${esc(tr(lang, 'passkeyServer'))}" data-noplatform="${esc(tr(lang, 'passkeyNoPlatform'))}" data-nowebauthn="${esc(tr(lang, 'passkeyNoWebAuthn'))}">${esc(tr(lang, 'passkeyFail'))}</p>
<p class="muted" id="pk-hint" hidden>${esc(tr(lang, 'passkeyHintAndroid'))}</p>` : ''}
${codes ? `<form method="post" action="${action}" class="stack">${csrf ? `<input type="hidden" name="csrf" value="${esc(csrf)}">` : ''}
<label>${esc(tr(lang, 'codeLabel'))}<input name="code" class="plain" inputmode="text" autocomplete="one-time-code" maxlength="12" required></label>
<button class="btn ${passkeys ? '' : 'primary'}" type="submit">${esc(tr(lang, 'codeGo2'))}</button></form>` : ''}`;
}

export function secondPage(lang, { passkeys, codes, error }) {
  return page(lang, tr(lang, 'secondTitle'), `<h1>${esc(tr(lang, 'secondTitle'))}</h1><p>${esc(tr(lang, 'secondIntro'))}</p>
${factorBlock(lang, { passkeys, codes, mode: 'second', action: '/login/zweiter-schritt', error })}`, { script: true });
}

export function confirmPage(lang, { csrf, passkeys, codes, providers, flow, error }) {
  const relogin = providers.length
    ? `<p>${esc(tr(lang, 'confirmRelogin'))}</p><div class="stack">${providers.map((p) => `<a class="btn primary" href="/start/${p.name}?f=${encodeURIComponent(flow)}">${esc(tr(lang, 'with', { name: p.label }))}</a>`).join('')}</div>`
    : '';
  return page(lang, tr(lang, 'confirmTitle'), `<h1>${esc(tr(lang, 'confirmTitle'))}</h1><p>${esc(tr(lang, 'confirmIntro'))}</p>
${factorBlock(lang, { passkeys, codes, mode: 'confirm', csrf, action: '/konto/bestaetigen', error })}${relogin}
<a class="btn" href="/konto">${esc(tr(lang, 'backAccount'))}</a>`, { script: true });
}

export function totpSetupPage(lang, { csrf, token, secret, uri, qr, error, origin = '' }) {
  const grouped = secret.match(/.{1,4}/g).join(' ');
  // Android (Chrome und Chromium-Browser): intent:// mit Ersatzseite, falls keine Authenticator-App den Link annimmt.
  const rest = uri.slice('otpauth://'.length);
  const intent = `intent://${rest}#Intent;scheme=otpauth;S.browser_fallback_url=${encodeURIComponent(`${origin}/hilfe/authenticator`)};end`;
  return page(lang, tr(lang, 'totpTitle'), `<h1>${esc(tr(lang, 'totpTitle'))}</h1>
<p>${esc(tr(lang, 'totpIntro'))}</p>
<div class="totp-pick">
<p class="totp-open"><a class="btn primary" href="${esc(uri)}" data-intent="${esc(intent)}" id="totp-open">${esc(tr(lang, 'totpOpen'))}</a></p>
<div class="qrbox">${qr}</div>
</div>
<p class="muted">${esc(tr(lang, 'totpManual'))}</p><p class="code">${esc(grouped)}</p>
${error ? `<p class="error" role="alert">${esc(error)}</p>` : ''}
<form method="post" action="/konto/totp-confirm" class="stack"><input type="hidden" name="csrf" value="${esc(csrf)}"><input type="hidden" name="token" value="${esc(token)}">
<label>${esc(tr(lang, 'totpCode'))}<input name="code" class="plain" inputmode="numeric" autocomplete="one-time-code" maxlength="6" pattern="[0-9]{6}" required></label>
<button class="btn primary" type="submit">${esc(tr(lang, 'totpActivate'))}</button></form>
<a class="btn" href="/konto">${esc(tr(lang, 'backAccount'))}</a>`);
}

export function recoveryPage(lang, codes) {
  return page(lang, tr(lang, 'recoveryTitle'), `<h1>${esc(tr(lang, 'recoveryTitle'))}</h1>
<p>${esc(tr(lang, 'recoveryIntro'))}</p>
<ul class="codes">${codes.map((x) => `<li class="code">${esc(x)}</li>`).join('')}</ul>
<p class="warn">${esc(tr(lang, 'recoveryWarn'))}</p>
<p class="muted">${esc(tr(lang, 'recoveryShare'))}</p>
<a class="btn primary" href="/konto?ok=saved">${esc(tr(lang, 'recoveryDone'))}</a>`);
}

export function codePage(lang, { loggedIn, flow, csrf, message, done }) {
  if (done) return page(lang, tr(lang, 'codeTitle'), `<h1>${esc(tr(lang, 'codeTitle'))}</h1><p>${esc(tr(lang, 'codeDone'))}</p>`);
  const body = loggedIn
    ? `<form method="post" action="/code" class="stack"><input type="hidden" name="csrf" value="${esc(csrf)}">
<label>${esc(tr(lang, 'codeIntro'))}<input name="user_code" class="upper" maxlength="9" autocomplete="one-time-code" autocapitalize="characters" required></label>
<button class="btn primary" type="submit">${esc(tr(lang, 'codeGo'))}</button></form>`
    : `<p>${esc(tr(lang, 'codeLogin'))}</p><a class="btn primary" href="/login?f=${encodeURIComponent(flow)}">${esc(tr(lang, 'title'))}</a>`;
  return page(lang, tr(lang, 'codeTitle'), `<h1>${esc(tr(lang, 'codeTitle'))}</h1>${message ? `<p class="error" role="alert">${esc(message)}</p>` : ''}${body}`);
}

/** Einrichtung GitHub: Formular mit App-Manifest an github.com (nur Inhaber, legt die App in seinem Konto an). */
export function githubSetupPage(lang, { origin, state }) {
  const manifest = {
    name: 'TrueGames Anmeldung',
    url: origin,
    description: 'Anmeldung für TrueGames-Spiele. Liest nur die Nutzer-ID.',
    redirect_url: `${origin}/setup/github/done`,
    callback_urls: [`${origin}/cb/github`],
    public: true,
    request_oauth_on_install: false,
    setup_on_update: false,
    hook_attributes: { url: `${origin}/setup/github/hook`, active: false },
    default_permissions: {},
  };
  return page(lang, 'GitHub', `
<h1>GitHub-Anmeldung einrichten</h1>
<p>Der Knopf öffnet GitHub mit fertigen Einstellungen für die App „TrueGames Anmeldung“. Die App bekommt keine Rechte und liest nur die Nutzer-ID.</p>
<p class="muted">Falls GitHub den Namen schon vergeben meldet, hänge dort einfach etwas an, z. B. „TrueGames Anmeldung byoernn“.</p>
<form method="post" action="https://github.com/settings/apps/new?state=${esc(state)}">
<input type="hidden" name="manifest" value="${esc(JSON.stringify(manifest))}">
<button class="btn primary" type="submit">GitHub-App anlegen</button>
</form>`);
}

export function githubSetupDone(lang, code) {
  return page(lang, 'GitHub', `
<h1>Fast fertig</h1>
<p>GitHub hat die App angelegt. Schicke diesen Einmal-Code an Claude. Er gilt eine Stunde und nur einmal:</p>
<p class="code">${esc(code)}</p>`);
}

/** Rücksprung in die App: Chrome übergibt einen App-Link aus dem Custom Tab zuverlässig erst nach einem Tipp. */
export function appCallbackPage(lang, { appHref, webHref }) {
  return page(lang, tr(lang, 'title'), `<h1>${esc(tr(lang, 'appDone'))}</h1>
<p>${esc(tr(lang, 'appHint'))}</p>
<div class="stack"><a class="btn primary" href="${esc(appHref)}">${esc(tr(lang, 'appOpen'))}</a>
<a class="btn" href="${esc(webHref)}">${esc(tr(lang, 'appBack'))}</a></div>`);
}

export function messagePage(lang, title, text, link) {
  return page(lang, title, `<h1>${esc(title)}</h1><p>${esc(text)}</p>${link ? `<a class="btn primary" href="${esc(link.href)}">${esc(link.label)}</a>` : ''}`);
}

export function providerLabel(name) {
  return { google: 'Google', microsoft: 'Microsoft', discord: 'Discord', github: 'GitHub' }[name] || name;
}

export const ID_CSS = `:root{color-scheme:light dark;--bg:#faf8f2;--card:#ffffff;--fg:#1d2433;--muted:#5b6475;--line:#c9cdd6;--strong:#1d2433;--primary:#1f4fb5;--on-primary:#ffffff;--danger:#b3261e;--ok:#1e7d32}
@media (prefers-color-scheme:dark){:root{--bg:#12151c;--card:#1b2029;--fg:#eef1f6;--muted:#a7b0c0;--line:#394150;--strong:#eef1f6;--primary:#8fb4ff;--on-primary:#0d1220;--danger:#ff8a80;--ok:#81c995}}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--fg);font:17px/1.5 system-ui,sans-serif}
main{max-width:34rem;margin:0 auto;padding:20px 14px 32px}h1{font-size:1.6rem;line-height:1.25;margin:0 0 .25rem}h2{font-size:1.1rem;margin:0 0 .5rem}p{margin:.5rem 0}
.card{background:var(--card);border:1px solid var(--line);border-radius:14px;padding:16px;margin:14px 0}
.card.danger-zone{border-color:var(--danger)}
.status{display:flex;align-items:center;gap:8px;font-weight:600;margin:0 0 .4rem}
.dot{width:10px;height:10px;border-radius:50%;flex:none;background:var(--muted)}.dot.on{background:var(--ok)}
.stack{display:flex;flex-direction:column;gap:10px;margin:12px 0}
.actions{display:flex;flex-direction:column;gap:10px;margin-top:12px}.actions form{display:contents}
@media (min-width:600px){.actions{flex-direction:row;flex-wrap:wrap}.actions .btn{width:auto;min-width:10rem}}
.btn{display:flex;align-items:center;justify-content:center;width:100%;min-height:48px;padding:10px 16px;border:2px solid var(--strong);border-radius:12px;background:transparent;color:inherit;text-decoration:none;font:inherit;font-weight:600;cursor:pointer;text-align:center}
.btn.primary{background:var(--primary);border-color:var(--primary);color:var(--on-primary)}
.btn.danger{border-color:var(--danger);color:var(--danger)}
.btn.small{width:auto;min-height:44px;padding:6px 14px;font-size:.95rem;white-space:nowrap}
.items{list-style:none;padding:0;margin:8px 0}.item{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:10px 0;border-top:1px solid var(--line)}
.item:first-child{border-top:0}.item div{display:flex;flex-direction:column;min-width:0}.item form{flex:none}
.muted{color:var(--muted)}.error{color:var(--danger)}.warn{color:var(--danger);font-weight:600}
.note{border-left:4px solid var(--line);padding:8px 12px;background:var(--card);border-radius:6px}.note.ok{border-color:var(--ok)}.note.error{border-color:var(--danger)}
.sep{display:flex;align-items:center;gap:10px;color:var(--muted);margin:4px 0}.sep::before,.sep::after{content:"";flex:1;border-top:1px solid var(--line)}
input{font:inherit;min-height:48px;padding:8px 12px;border:2px solid var(--line);border-radius:10px;background:transparent;color:inherit;width:100%}
input:focus{outline:2px solid var(--primary);outline-offset:1px;border-color:var(--primary)}input.upper{text-transform:uppercase;letter-spacing:.1em}
label{display:flex;flex-direction:column;gap:6px}input.plain{text-transform:none}
.totp-pick{display:flex;flex-direction:column}.totp-open{order:2}.qrbox{order:1;max-width:16rem;width:100%;margin:8px auto}@media (pointer:coarse){.totp-open{order:1}.qrbox{order:2}}
.qr{width:100%;height:auto;display:block;border-radius:8px}.code{font-family:ui-monospace,monospace;font-size:1.1rem;letter-spacing:.08em;overflow-wrap:anywhere}
.codes{display:grid;grid-template-columns:1fr 1fr;gap:6px 16px;list-style:none;padding:0}
a:focus-visible,button:focus-visible{outline:3px solid var(--primary);outline-offset:2px}
footer{margin-top:2rem;font-size:.9rem}footer a{color:var(--muted)}`;

// Skript der Seiten: Passkey-Abläufe und Bestätigung beim Löschen.
export const ID_JS = `const b64 = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\\+/g, '-').replace(/\\//g, '_').replace(/=+$/, '');
const unb64 = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4)), (c) => c.charCodeAt(0));
const flowEl = document.getElementById('flow');
const err = document.getElementById('pk-error');
async function post(url, body) {
  const r = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  const j = await r.json().catch(() => ({}));
  if (j.redirect && j.error) { location.href = j.redirect; throw Object.assign(new Error('redirect'), { server: true, quiet: true }); }
  if (!r.ok) { const x = new Error(j.error || 'http_' + r.status); x.server = true; throw x; }
  return j;
}
for (const btn of document.querySelectorAll('[data-passkey]')) {
  btn.addEventListener('click', async () => {
    const mode = btn.dataset.passkey;
    const f = flowEl?.dataset.flow || '';
    err && (err.hidden = true);
    try {
      const o = await post('/passkey/options', { mode, f });
      let cred;
      const get = mode === 'login' || mode === 'second' || mode === 'confirm';
      if (get) {
        cred = await navigator.credentials.get({ publicKey: { challenge: unb64(o.challenge), rpId: o.rpId, userVerification: mode === 'login' ? 'preferred' : 'required', timeout: 120000,
          allowCredentials: (o.allow || []).map((id) => ({ type: 'public-key', id: unb64(id) })) } });
      } else {
        cred = await navigator.credentials.create({ publicKey: {
          challenge: unb64(o.challenge), rp: { id: o.rpId, name: 'TrueGames' },
          user: { id: unb64(o.userId), name: o.userName, displayName: o.userName },
          pubKeyCredParams: [{ type: 'public-key', alg: -7 }, { type: 'public-key', alg: -257 }],
          authenticatorSelection: { residentKey: 'required', requireResidentKey: true, userVerification: 'required' }, attestation: 'none', timeout: 120000,
          excludeCredentials: (o.exclude || []).map((id) => ({ type: 'public-key', id: unb64(id) })) } });
      }
      const r = cred.response;
      const response = get
        ? { clientDataJSON: b64(r.clientDataJSON), authenticatorData: b64(r.authenticatorData), signature: b64(r.signature), userHandle: r.userHandle ? b64(r.userHandle) : null }
        : { clientDataJSON: b64(r.clientDataJSON), attestationObject: b64(r.attestationObject) };
      const done = await post('/passkey/finish', { token: o.token, f, credential: { id: cred.id, response } });
      location.href = done.redirect;
    } catch (e) {
      if (e.quiet) return;
      const P = window.PublicKeyCredential;
      const uvpaa = P && P.isUserVerifyingPlatformAuthenticatorAvailable ? await P.isUserVerifyingPlatformAuthenticatorAvailable().catch(() => 'err') : 'none';
      if (err) {
        const d = err.dataset;
        const android = /Android/i.test(navigator.userAgent);
        // Ohne Passkey-Unterstützung im Browser: verständliche Erklärung statt „Abgebrochen“
        if (!P) err.textContent = d.nowebauthn;
        else if (e.name === 'NotAllowedError' && uvpaa === false && android) err.textContent = d.noplatform;
        else err.textContent = e.name === 'NotAllowedError' || e.name === 'AbortError' ? d.cancel : e.name === 'InvalidStateError' ? d.exists : e.server ? d.server.replace('{code}', e.message) : d.server.replace('{code}', e.name || 'error');
        // Technische Angabe für die Fehlersuche (Fehlername des Browsers, ohne persönliche Daten)
        if (!e.server && e.name) err.textContent += ' [' + e.name + (e.message ? ': ' + String(e.message).slice(0, 120) : '') + ']';
      }
      // Fehlerbericht für die Fehlersuche: nur technische Angaben, kein Konto, kein Schlüssel
      try {
        const caps = P && P.getClientCapabilities ? await P.getClientCapabilities().catch(() => null) : null;
        fetch('/passkey/report', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ mode, name: e.name || '', message: String(e.message || '').slice(0, 200), server: !!e.server, uvpaa, caps, ua: navigator.userAgent.slice(0, 200) }) }).catch(() => {});
      } catch { /* egal */ }
      if (err) err.hidden = false;
    }
  });
}
// Hinweis vorab: Android-Browser ohne Passkeys (z. B. manche Chromium-Ableger)
const hint = document.getElementById('pk-hint');
if (hint && /Android/i.test(navigator.userAgent)) {
  const P = window.PublicKeyCredential;
  (P && P.isUserVerifyingPlatformAuthenticatorAvailable ? P.isUserVerifyingPlatformAuthenticatorAvailable().catch(() => true) : Promise.resolve(false))
    .then((ok) => { if (!ok) hint.hidden = false; });
}
const totpOpen = document.getElementById('totp-open');
if (totpOpen && /Android/i.test(navigator.userAgent) && totpOpen.dataset.intent) totpOpen.href = totpOpen.dataset.intent;
for (const form of document.querySelectorAll('form[data-confirm]')) {
  form.addEventListener('submit', (e) => { if (!confirm(form.dataset.confirm)) e.preventDefault(); });
}`;

// Kennung für /id.js und /id.css aus dem Inhalt: Neue Versionen umgehen den Browser-Cache (max-age 1 h).
let _v = null;
function assetV() {
  if (_v) return _v;
  let h = 2166136261;
  for (const ch of ID_JS + ID_CSS) { h ^= ch.charCodeAt(0); h = Math.imul(h, 16777619) >>> 0; }
  return (_v = h.toString(36));
}
