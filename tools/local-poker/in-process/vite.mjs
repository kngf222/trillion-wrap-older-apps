// Stand-in for vite as local-poker's server uses it: createServer(...) answering an object with middlewares.
// Playing a hand serves no page, so every request falls through to the server's own 404.
export async function createServer() {
  return { middlewares: (request, response, next) => next() };
}
