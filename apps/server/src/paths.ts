import { fileURLToPath } from 'node:url';
import path from 'node:path';

/** Absolute path of the repository root (…/interview-prep). */
export const REPO_ROOT = path.resolve(fileURLToPath(new URL('../../../', import.meta.url)));
