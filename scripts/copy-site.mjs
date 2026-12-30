// The GitHub Pages site: the front page from site/ at the top, next to the game in play/.
import { cpSync } from 'node:fs';

cpSync('site', 'dist-site', { recursive: true });
