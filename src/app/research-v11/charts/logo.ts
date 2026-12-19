import { readFileSync } from 'node:fs';
import { join } from 'node:path';

// SVGs loaded as images cannot fetch a separate logo. Read the public mark on the server.
export const logoHref = 'data:image/svg+xml;base64,' +
  readFileSync(join(process.cwd(), 'public/lf-logo.svg')).toString('base64');
