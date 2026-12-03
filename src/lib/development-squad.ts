import { agentteamsApi } from './agentteams-api';
import { matrixApi } from './matrix-api';
import { useMatrixStore } from './matrix-store';
import { developmentSquadNameError, developmentSquadRepositorySlug } from './development-squad-repository';
import { DEVELOPMENT_ROLES } from './development-squad-template';
import { $t } from '@/lib/i18n';
export { DEVELOPMENT_ROLES } from './development-squad-template';

export interface SquadDeploymentRequest { name: string; repository: string; model?: string; githubMcp?: string; requestId: string }
export interface SquadDeploymentResult { teamName: string; managerName: string; roomId: string; eventId: string }

export function developmentSquadPrompt(request: SquadDeploymentRequest): string {
  return $t('lib.development-squad.developmentSquadPrompt.6', request.requestId, request.name, request.repository, request.model?.trim() ? $t('lib.development-squad.developmentSquadPrompt.1', request.model.trim()) : $t('lib.development-squad.developmentSquadPrompt.2'), request.githubMcp ? $t('lib.development-squad.developmentSquadPrompt.3', request.githubMcp, request.githubMcp, request.githubMcp) : $t('lib.development-squad.developmentSquadPrompt.4'), DEVELOPMENT_ROLES.map(role => `${request.name}-${role.id} → ${role.skillName}`).join($t('lib.development-squad.developmentSquadPrompt.5')), request.repository, request.name);
}

/** The Dashboard submits intent; the Manager owns provisioning and its receipts. */
export async function deployDevelopmentSquad(request: SquadDeploymentRequest): Promise<SquadDeploymentResult> {
  const invalidName = developmentSquadNameError(request.name);
  if (invalidName) throw new Error(invalidName);
  const repository = developmentSquadRepositorySlug(request.repository);
  if (!repository) throw new Error($t('lib.development-squad.deployDevelopmentSquad.1'));
  if (request.githubMcp && !/^[a-z][a-z0-9-]{0,39}$/.test(request.githubMcp)) throw new Error($t('lib.development-squad.deployDevelopmentSquad.2'));
  if (request.model?.trim() && !/^[A-Za-z0-9][A-Za-z0-9._:/-]*$/.test(request.model.trim())) throw new Error($t('lib.development-squad.deployDevelopmentSquad.3'));
  const { homeserver, accessToken, isLoggedIn } = useMatrixStore.getState();
  if (!isLoggedIn || !homeserver || !accessToken) throw new Error($t('lib.development-squad.deployDevelopmentSquad.4'));
  const manager = (await agentteamsApi.listManagers()).find(item => item.name === 'default');
  if (!manager?.roomID || !manager.matrixUserID || manager.phase !== 'Running') throw new Error($t('lib.development-squad.deployDevelopmentSquad.5'));
  const joined = await matrixApi.getJoinedRooms(homeserver, accessToken);
  if (!joined.joined_rooms.includes(manager.roomID)) throw new Error($t('lib.development-squad.deployDevelopmentSquad.6'));
  const receipt = await matrixApi.sendMessage(homeserver, accessToken, manager.roomID, developmentSquadPrompt({ ...request, repository }), {
    mentions: { user_ids: [manager.matrixUserID] },
  });
  return { teamName: request.name, managerName: manager.name, roomId: manager.roomID, eventId: receipt.event_id };
}
