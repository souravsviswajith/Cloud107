export const BLUEPRINT_ID_PATTERN = /^[a-zA-Z0-9_-]+$/;
export const WORKSPACE_NAME_PATTERN = /^[a-zA-Z0-9 ._-]+$/;

export const MAX_ID_LENGTH = 128;
export const MAX_DISPLAY_NAME_LENGTH = 100;
export const MAX_EMAIL_LENGTH = 254;
export const MAX_WORKSPACE_NAME_LENGTH = 80;
export const MAX_NOTES_LENGTH = 500;
export const MAX_ACTION_LENGTH = 100;
export const MAX_TARGET_LENGTH = 100;
export const MIN_CPU_CORES = 1;
export const MAX_CPU_CORES = 64;
export const MIN_MEMORY_GB = 1;
export const MAX_MEMORY_GB = 256;

export const VALID_REGIONS = ['asia-south1', 'us-central1', 'europe-west1', 'local-node'] as const;
export type WorkspaceRegion = (typeof VALID_REGIONS)[number];

export const VALID_PROFILE_STATUSES = ['ready', 'stopped', 'archived'] as const;
export type WorkspaceProfileStatus = (typeof VALID_PROFILE_STATUSES)[number];

export interface WorkspaceProfileInput {
  name: string;
  region: WorkspaceRegion;
  cpuCores: number;
  memoryGb: number;
  notes: string;
}

export interface ValidationResult<T> {
  valid: boolean;
  value?: T;
  error?: string;
}

export function isValidBlueprintId(value: string): boolean {
  return (
    typeof value === 'string' &&
    value.length >= 1 &&
    value.length <= MAX_ID_LENGTH &&
    BLUEPRINT_ID_PATTERN.test(value)
  );
}

export function sanitizeBoundedString(value: string, maxLength: number): string {
  return value.trim().slice(0, maxLength);
}

export function validateWorkspaceProfileInput(
  raw: WorkspaceProfileInput,
): ValidationResult<WorkspaceProfileInput> {
  const name = raw.name.trim();
  if (!name) {
    return { valid: false, error: 'Environment name is required.' };
  }
  if (name.length > MAX_WORKSPACE_NAME_LENGTH) {
    return {
      valid: false,
      error: `Environment name must be at most ${MAX_WORKSPACE_NAME_LENGTH} characters.`,
    };
  }
  if (!WORKSPACE_NAME_PATTERN.test(name)) {
    return {
      valid: false,
      error: 'Environment name can only use letters, numbers, spaces, dots, hyphens, and underscores.',
    };
  }

  if (!VALID_REGIONS.includes(raw.region)) {
    return { valid: false, error: 'Select a valid target region.' };
  }

  const cpuCores = Math.trunc(Number(raw.cpuCores));
  if (!Number.isFinite(cpuCores) || cpuCores < MIN_CPU_CORES || cpuCores > MAX_CPU_CORES) {
    return {
      valid: false,
      error: `vCPU cores must be a whole number between ${MIN_CPU_CORES} and ${MAX_CPU_CORES}.`,
    };
  }

  const memoryGb = Math.trunc(Number(raw.memoryGb));
  if (!Number.isFinite(memoryGb) || memoryGb < MIN_MEMORY_GB || memoryGb > MAX_MEMORY_GB) {
    return {
      valid: false,
      error: `Memory (GB) must be a whole number between ${MIN_MEMORY_GB} and ${MAX_MEMORY_GB}.`,
    };
  }

  const notes = raw.notes.trim();
  if (notes.length > MAX_NOTES_LENGTH) {
    return {
      valid: false,
      error: `Notes must be at most ${MAX_NOTES_LENGTH} characters.`,
    };
  }

  return {
    valid: true,
    value: {
      name,
      region: raw.region,
      cpuCores,
      memoryGb,
      notes,
    },
  };
}
