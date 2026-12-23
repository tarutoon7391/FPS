// サーバーの起動口（npm start）。
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createGameServer } from './app.js';

// 手元では .env があれば PORT だけ読む（パッケージは足さない）
function portFromDotEnv() {
  try {
    const file = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '.env');
    const m = fs.readFileSync(file, 'utf8').match(/^\s*PORT\s*=\s*"?(\d+)"?\s*$/m);
    return m ? Number(m[1]) : 0;
  } catch { return 0; }
}

const PORT = Number(process.env.PORT) || portFromDotEnv() || 3000;   // Railway では PORT が自動で渡される
const { httpServer, close } = createGameServer();

httpServer.listen(PORT, () => {
  console.log(`FPS サーバーを起動した: http://localhost:${PORT}`);
});

// 停止の合図が来たら、接続を閉じてから終わる
for (const sig of ['SIGINT', 'SIGTERM']) {
  process.on(sig, () => {
    console.log(`${sig} を受け取ったので終わる`);
    close().finally(() => process.exit(0));
    setTimeout(() => process.exit(0), 3000).unref();
  });
}
