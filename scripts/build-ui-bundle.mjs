import { readFile, writeFile } from 'fs/promises';
import { resolve } from 'path';

async function main() {
  const root = process.cwd();
  const scriptPath = resolve(root, '.generated-ui', 'dashboard.bundle.js');
  const stylePath = resolve(root, '.generated-ui', 'dashboard.bundle.css');
  const targetPath = resolve(root, 'src', 'dashboard', 'ui-bundle.ts');

  const [script, style] = await Promise.all([
    readFile(scriptPath, 'utf-8'),
    readFile(stylePath, 'utf-8')
  ]);
  const sanitizedScript = script.replaceAll(
    'process.env.NODE_ENV',
    '"production"',
  );

  const output = `export const EMBEDDED_DASHBOARD_BUNDLE = {
  style: ${JSON.stringify(style)},
  script: ${JSON.stringify(sanitizedScript)}
};
`;

  await writeFile(targetPath, output, 'utf-8');
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
