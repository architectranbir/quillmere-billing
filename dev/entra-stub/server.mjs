// Stands in for Entra ID and for the managed identity endpoint of Container Apps, only for tests.
// It checks what Entra ID checks: the redirect address, PKCE, and the identity of the application.
import { createHash, createPublicKey, generateKeyPairSync, randomUUID, sign, verify } from 'node:crypto';
import http from 'node:http';

const port = 4005;
const outside = process.env.PUBLIC_URL ?? 'http://localhost:4015';
const app = { id: 'quillmere-web', redirect: process.env.REDIRECT_URL ?? 'http://localhost:5080/auth/callback' };
const issuer = 'http://entra.test/v2.0';
const exchange = 'api://AzureADTokenExchange';
const people = { maya: 'maya@example.test', omar: 'omar@example.test', grace: 'grace@example.test', stranger: 'stranger@example.test' };
const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const state = { seconds: 3600, refreshes: 0, blocked: [], codes: new Map(), refresh: new Map() };

const b64 = (o) => Buffer.from(typeof o === 'string' ? o : JSON.stringify(o)).toString('base64url');
const now = () => Math.floor(Date.now() / 1000);
const token = (claims, seconds = state.seconds) => {
  const text = `${b64({ alg: 'RS256', typ: 'JWT', kid: 'one' })}.${b64({ iss: issuer, iat: now(), nbf: now(), exp: now() + Math.max(seconds, 60), ...claims })}`;
  return `${text}.${sign('sha256', Buffer.from(text), privateKey).toString('base64url')}`;
};
const isOurs = (jwt) => {
  const [head, body, signature] = (jwt ?? '').split('.');
  if (!signature || !verify('sha256', Buffer.from(`${head}.${body}`), publicKey, Buffer.from(signature, 'base64url'))) return false;
  const claims = JSON.parse(Buffer.from(body, 'base64url'));
  return claims.aud === exchange && claims.sub === 'id-web-bff' && claims.exp > now();
};
const forPerson = (oid) => {
  const refresh_token = randomUUID();
  state.refresh.set(refresh_token, oid);
  return { token_type: 'Bearer', expires_in: state.seconds, access_token: token({ aud: 'quillmere-api', oid, scp: 'Billing.Use' }), refresh_token };
};

http.createServer(async (req, res) => {
  const url = new URL(req.url, outside);
  const send = (status, body, type = 'application/json') => { res.writeHead(status, { 'content-type': type }); res.end(typeof body === 'string' ? body : JSON.stringify(body)); };
  const go = (to) => { res.writeHead(302, { location: to }); res.end(); };
  const q = url.searchParams;
  let text = '';
  for await (const part of req) text += part;

  switch (`${req.method} ${url.pathname}`) {
    case 'GET /health': return send(200, {});
    case 'POST /control': return Object.assign(state, JSON.parse(text)) && send(200, { refreshes: state.refreshes });
    case 'GET /v2.0/.well-known/openid-configuration': return send(200, {
      issuer, authorization_endpoint: `${outside}/authorize`, token_endpoint: `http://entra:${port}/token`, jwks_uri: `http://entra:${port}/keys`, end_session_endpoint: `${outside}/logout`,
      response_types_supported: ['code'], subject_types_supported: ['pairwise'], id_token_signing_alg_values_supported: ['RS256'],
    });
    case 'GET /keys': return send(200, { keys: [{ ...createPublicKey(publicKey).export({ format: 'jwk' }), kid: 'one', use: 'sig', alg: 'RS256' }] });
    case 'GET /authorize': {
      if (q.get('client_id') !== app.id || q.get('redirect_uri') !== app.redirect || q.get('code_challenge_method') !== 'S256' || q.get('response_type') !== 'code') return send(400, 'Unknown application, address or missing PKCE.', 'text/plain');
      const person = people[q.get('person')];
      if (!person) return send(200, `<!doctype html><title>Company sign-in</title><h1>Company sign-in</h1>${Object.keys(people).map((p) => `<p><a href="?${q.toString().replace(/&/g, '&amp;')}&amp;person=${p}">${p}</a></p>`).join('')}`, 'text/html');
      const code = randomUUID();
      state.codes.set(code, { person, challenge: q.get('code_challenge'), nonce: q.get('nonce') });
      return go(`${app.redirect}?code=${code}&state=${encodeURIComponent(q.get('state'))}`);
    }
    case 'POST /token': {
      const form = new URLSearchParams(text);
      if (form.get('client_id') !== app.id || !isOurs(form.get('client_assertion'))) return send(401, { error: 'invalid_client' });
      if (form.get('grant_type') === 'authorization_code') {
        const code = state.codes.get(form.get('code'));
        state.codes.delete(form.get('code'));
        if (!code || createHash('sha256').update(form.get('code_verifier') ?? '').digest('base64url') !== code.challenge) return send(400, { error: 'invalid_grant' });
        return send(200, { ...forPerson(code.person), id_token: token({ aud: app.id, sub: code.person, oid: code.person, nonce: code.nonce }) });
      }
      const person = state.refresh.get(form.get('refresh_token'));
      if (form.get('grant_type') !== 'refresh_token' || !person || state.blocked.includes(person)) return send(400, { error: 'invalid_grant' });
      state.refreshes++;
      return send(200, forPerson(person));
    }
    case 'GET /identity': { // the managed identity endpoint
      if (req.headers['x-identity-header'] !== 'for-tests') return send(401, {});
      const resource = q.get('resource');
      const id = q.get('client_id');
      const claims = resource === exchange ? { aud: exchange, sub: id } : resource === 'api://quillmere' ? { aud: 'quillmere-api', sub: id, oid: id, roles: ['Service'] } : undefined;
      return claims ? send(200, { access_token: token(claims, 3600), expires_on: String(now() + 3600), resource, token_type: 'Bearer', client_id: id }) : send(400, {});
    }
    case 'GET /logout': return go(q.get('post_logout_redirect_uri') === new URL(app.redirect).origin ? q.get('post_logout_redirect_uri') : outside);
    default: return send(404, {});
  }
}).listen(port, () => console.log(`Entra ID stand-in on port ${port}`));
