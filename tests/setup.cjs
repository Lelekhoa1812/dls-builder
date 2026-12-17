// `server-only` throws outside a React Server Components build. Tests run plain Node, so stub it.
const path = require.resolve("server-only");
require.cache[path] = { id: path, filename: path, loaded: true, exports: {} };
