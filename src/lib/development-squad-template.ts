import { $t } from '@/lib/i18n';
export const DEVELOPMENT_SQUAD_SKILL_BASE = 'https://agentteams.cloud/skills/development-squad/v1';

export const DEVELOPMENT_ROLES = [
  { id: 'leader', get title() { return $t('lib.development-squad-template.DEVELOPMENT_ROLES.1'); }, skillName: 'dev-squad-leader', get description() { return $t('lib.development-squad-template.DEVELOPMENT_ROLES.2'); } },
  { id: 'developer', get title() { return $t('lib.development-squad-template.DEVELOPMENT_ROLES.3'); }, skillName: 'dev-squad-developer', get description() { return $t('lib.development-squad-template.DEVELOPMENT_ROLES.4'); } },
  { id: 'reviewer', get title() { return $t('lib.development-squad-template.DEVELOPMENT_ROLES.5'); }, skillName: 'dev-squad-reviewer', get description() { return $t('lib.development-squad-template.DEVELOPMENT_ROLES.6'); } },
  { id: 'tester', get title() { return $t('lib.development-squad-template.DEVELOPMENT_ROLES.7'); }, skillName: 'dev-squad-tester', get description() { return $t('lib.development-squad-template.DEVELOPMENT_ROLES.8'); } },
] as const;

