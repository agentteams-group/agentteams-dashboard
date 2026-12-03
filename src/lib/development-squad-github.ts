import { apiUrl, extractErrorDetail, requestJson } from '@/lib/api-base';
import { agentteamsApi } from './agentteams-api';
import { $t } from '@/lib/i18n';

export async function findSquadGithubMcp(team: string) {
  const { servers } = await agentteamsApi.listMcpServers();
  return [`github-${team}`, 'github', 'mcp-github'].map(name => servers.find(server => server.name === name
    && server.managed && server.verification?.success)).find(Boolean)?.name;
}

export async function configureSquadGithubMcp(team: string, repository: string, token: string) {
  if (!globalThis.crypto?.subtle) throw new Error($t('lib.development-squad-github.configureSquadGithubMcp.1'));
  const endpoint = apiUrl('/api/agentteams/mcps/github');
  const { publicKey } = await requestJson<{ publicKey: string }>(endpoint);
  const key = await crypto.subtle.importKey('spki', Uint8Array.from(atob(publicKey), char => char.charCodeAt(0)),
    { name: 'RSA-OAEP', hash: 'SHA-256' }, false, ['encrypt']);
  const cipher = await crypto.subtle.encrypt({ name: 'RSA-OAEP' }, key, new TextEncoder().encode(token));
  const response = await fetch(endpoint, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ team, repository, encryptedToken: btoa(String.fromCharCode(...new Uint8Array(cipher))) }),
  });
  if (!response.ok) throw new Error(await extractErrorDetail(response, $t('lib.development-squad-github.configureSquadGithubMcp.2')));
  return await response.json() as { name: string };
}
