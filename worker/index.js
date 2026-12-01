// Entry point for the logpose Worker.
//
// Every page, image and script is a static file in ./public and is served
// directly, without running this code. A request only reaches here when it
// matches no file, and it is handed straight back to the static site, which
// answers with the 404 page exactly as before.
//
// The file exists so the Worker can hold settings (secrets and bindings),
// which Cloudflare does not allow on a Worker made of static files alone.
export default {
  fetch(request, env) {
    return env.ASSETS.fetch(request);
  },
};
