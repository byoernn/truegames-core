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
<p class="muted">${esc(tr(lang, 'otherWay'))}</p>` : ''}
<div class="stack" data-flow="${esc(flow)}" id="flow">
  ${current?.hasPasskey ? '' : `<button class="btn ${current ? '' : 'primary'}" type="button" data-passkey="login">${esc(tr(lang, 'passkey'))}</button>`}
  ${btns}
  <p class="muted">${esc(tr(lang, 'or'))}</p>
  <button class="btn" type="button" data-passkey="register">${esc(tr(lang, 'passkeyNew'))}</button>
  <p class="error" role="alert" id="pk-error" hidden data-cancel="${esc(tr(lang, 'passkeyCancel'))}" data-exists="${esc(tr(lang, 'passkeyExists'))}" data-server="${esc(tr(lang, 'passkeyServer'))}" data-noplatform="${esc(tr(lang, 'passkeyNoPlatform'))}" data-nowebauthn="${esc(tr(lang, 'passkeyNoWebAuthn'))}">${esc(tr(lang, 'passkeyFail'))}</p>
<p class="muted" id="pk-hint" hidden>${esc(tr(lang, 'passkeyHintAndroid'))}</p>
</div>
<p class="muted">${esc(tr(lang, 'privacyShort'))}</p>`, { script: true });
}

export function accountPage(lang, { summary, providers, flow, csrf, error, ok, fresh = true }) {
  // Datum nach Doku-Standard: TT.MM.JJJJ (Deutsch), sonst JJJJ-MM-TT
  const d = (ms) => { const [y, m, dd] = new Date(ms).toISOString().slice(0, 10).split('-'); return lang === 'de' ? `${dd}.${m}.${y}` : `${y}-${m}-${dd}`; };
  const total = summary.logins.length + summary.passkeys.length;
  const form = (action, label, extra = '', cls = 'btn small') => `<form method="post" action="${action}"><input type="hidden" name="csrf" value="${esc(csrf)}">${extra}<button class="${cls}" type="submit">${esc(label)}</button></form>`;
  const logins = summary.logins.map((l) => `<li>${esc(providerLabel(l.provider))} · ${d(l.added)} ${total > 1 ? form('/konto/remove-login', tr(lang, 'remove'), `<input type="hidden" name="login" value="${esc(l.login)}">`) : ''}</li>`).join('');
  const keys = summary.passkeys.map((k) => `<li>${esc(tr(lang, 'passkeyItem', { date: d(k.added) }))} ${total > 1 ? form('/konto/remove-passkey', tr(lang, 'remove'), `<input type="hidden" name="cred" value="${esc(k.credId)}">`) : ''}</li>`).join('');
  const add = providers.filter((p) => !summary.logins.some((l) => l.provider === p.name))
    .map((p) => `<a class="btn small" href="/start/${p.name}?f=${encodeURIComponent(flow)}">${esc(p.label)}</a>`).join('');
  return page(lang, tr(lang, 'account'), `
<h1>${esc(tr(lang, 'account'))}</h1>
<p class="muted">${esc(tr(lang, 'created', { date: d(summary.created) }))}</p>
<h2>${esc(tr(lang, 'username'))}</h2>
<form method="post" action="/konto/name" class="stack"><input type="hidden" name="csrf" value="${esc(csrf)}">
<label>${esc(tr(lang, 'usernameHint'))}<input name="name" maxlength="16" autocomplete="nickname" value="${esc(summary.name || '')}"></label>
<button class="btn small" type="submit">${esc(tr(lang, 'save'))}</button></form>
${error ? `<p class="error" role="alert">${esc(error)}</p>` : ''}${ok ? `<p class="muted" role="status">${esc(ok)}</p>` : ''}
<h2>${esc(tr(lang, 'logins'))}</h2><ul>${logins}</ul>
<h2>${esc(tr(lang, 'passkeys'))}</h2><ul>${keys}</ul>
<h2>${esc(tr(lang, 'addLogin'))}</h2>
<div class="row" data-flow="${esc(flow)}" id="flow">${add}<button class="btn small" type="button" data-passkey="add">${esc(tr(lang, 'passkeyAdd'))}</button></div>
<p class="error" role="alert" id="pk-error" hidden data-cancel="${esc(tr(lang, 'passkeyAddCancel'))}" data-exists="${esc(tr(lang, 'passkeyExists'))}" data-server="${esc(tr(lang, 'passkeyServer'))}" data-noplatform="${esc(tr(lang, 'passkeyNoPlatform'))}" data-nowebauthn="${esc(tr(lang, 'passkeyNoWebAuthn'))}">${esc(tr(lang, 'passkeyFail'))}</p>
<p class="muted" id="pk-hint" hidden>${esc(tr(lang, 'passkeyHintAndroid'))}</p>
${total < 2 ? `<p class="warn">${esc(tr(lang, 'lastWarn'))}</p>` : ''}
${securitySection(lang, summary, form, d)}
${fresh ? '' : `<p class="muted">${esc(tr(lang, 'confirmHint'))}</p>`}
<div class="stack">
${form('/konto/logout', tr(lang, 'logout'), '', 'btn')}
${form('/konto/logout-all', tr(lang, 'logoutAll'), '', 'btn')}
<form method="post" action="/konto/delete" data-confirm="${esc(tr(lang, 'deleteConfirm'))}"><input type="hidden" name="csrf" value="${esc(csrf)}"><button class="btn danger" type="submit">${esc(tr(lang, 'delete'))}</button></form>
</div>`, { script: true });
}

function securitySection(lang, summary, form, d) {
  const sec = summary.security;
  const factor = summary.passkeys.length > 0 || sec.totp;
  const totp = sec.totp
    ? `<li>${esc(tr(lang, 'totpOn', { date: d(sec.totpAdded) }))} ${form('/konto/totp-remove', tr(lang, 'remove'))}</li>`
    : `<li>${esc(tr(lang, 'totpOff'))} ${form('/konto/totp-start', tr(lang, 'totpSetup'))}</li>`;
  const req = factor
    ? `<li>${esc(tr(lang, sec.require2 ? 'require2On' : 'require2Off'))} ${form('/konto/require2', tr(lang, sec.require2 ? 'turnOff' : 'turnOn'), `<input type="hidden" name="on" value="${sec.require2 ? '0' : '1'}">`)}</li>`
    : `<li class="muted">${esc(tr(lang, 'require2Need'))}</li>`;
  const rec = factor ? `<li>${esc(tr(lang, 'recoveryLeft', { n: sec.recoveryLeft }))} ${form('/konto/recovery-new', tr(lang, 'recoveryNew'))}</li>` : '';
  return `<h2>${esc(tr(lang, 'security'))}</h2><p class="muted">${esc(tr(lang, 'securityHint'))}</p><ul>${req}${totp}${rec}</ul>`;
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
<a class="btn primary" href="/konto?ok=saved">${esc(tr(lang, 'recoveryDone'))}</a>`);
}

export function codePage(lang, { loggedIn, flow, csrf, message, done }) {
  if (done) return page(lang, tr(lang, 'codeTitle'), `<h1>${esc(tr(lang, 'codeTitle'))}</h1><p>${esc(tr(lang, 'codeDone'))}</p>`);
  const body = loggedIn
    ? `<form method="post" action="/code" class="stack"><input type="hidden" name="csrf" value="${esc(csrf)}">
<label>${esc(tr(lang, 'codeIntro'))}<input name="user_code" maxlength="9" autocomplete="one-time-code" autocapitalize="characters" required></label>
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

export const ID_CSS = `:root{color-scheme:light dark;--bg:#faf8f2;--fg:#1d2433;--muted:#5b6475;--line:#1d2433;--primary:#1f4fb5;--danger:#b3261e}
@media (prefers-color-scheme:dark){:root{--bg:#161a22;--fg:#eef1f6;--muted:#a7b0c0;--line:#eef1f6;--primary:#8fb4ff;--danger:#ff8a80}}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--fg);font:17px/1.5 system-ui,sans-serif}
main{max-width:30rem;margin:0 auto;padding:24px 16px}h1{font-size:1.6rem;margin:0 0 .5rem}h2{font-size:1.1rem;margin:1.2rem 0 .4rem}
.stack{display:flex;flex-direction:column;gap:10px;margin:12px 0}.row{display:flex;flex-wrap:wrap;gap:8px}
.btn{display:block;text-align:center;padding:12px 14px;border:2px solid var(--line);border-radius:10px;background:transparent;color:inherit;text-decoration:none;font:inherit;cursor:pointer}
.btn.small{display:inline-block;padding:4px 10px;font-size:.9rem}.btn.primary{background:var(--primary);border-color:var(--primary);color:var(--bg)}.btn.danger{border-color:var(--danger);color:var(--danger)}
.muted{color:var(--muted)}.error{color:var(--danger)}.warn{color:var(--danger);font-weight:600}ul{padding-left:1.2rem}li{margin:6px 0}li form{display:inline}
input{font:inherit;padding:8px;border:2px solid var(--line);border-radius:8px;background:transparent;color:inherit;width:100%;text-transform:uppercase;letter-spacing:.1em}
label{display:flex;flex-direction:column;gap:6px}input.plain{text-transform:none}.totp-pick{display:flex;flex-direction:column}.totp-open{order:2}.qrbox{order:1;max-width:16rem;margin:8px auto}@media (pointer:coarse){.totp-open{order:1}.qrbox{order:2}}.qr{width:100%;height:auto;display:block}.code{font-family:ui-monospace,monospace;font-size:1.1rem;letter-spacing:.08em}.codes{columns:2;list-style:none;padding:0}footer{margin-top:2rem;font-size:.9rem}footer a{color:var(--muted)}`;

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
