// Gefälschter OAuth-Anbieter für Tests: /authorize leitet sofort mit Code zurück, /token und /user antworten.
export default {
  async fetch(req) {
    const url = new URL(req.url);
    if (url.pathname === '/authorize') {
      const back = new URL(url.searchParams.get('redirect_uri'));
      back.searchParams.set('code', `code-${url.searchParams.get('login_hint') || 'u1'}`);
      back.searchParams.set('state', url.searchParams.get('state'));
      return Response.redirect(back.toString(), 302);
    }
    if (url.pathname === '/token') {
      const body = new URLSearchParams(await req.text());
      if (body.get('client_secret') !== 'gh-secret') return new Response('{}', { status: 401 });
      return Response.json({ access_token: `at-${body.get('code')}` });
    }
    if (url.pathname === '/user') {
      const at = (req.headers.get('authorization') || '').replace('Bearer at-code-', '');
      return Response.json({ id: `42${at}`, login: 'wird-verworfen' });
    }
    return new Response('nf', { status: 404 });
  },
};
