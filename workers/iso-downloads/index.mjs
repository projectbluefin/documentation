import { handleIsoRequest, syncDailyDownloads } from "./handler.mjs";

export default {
  fetch(request, env) {
    return handleIsoRequest(request, env);
  },
  scheduled(_event, env, ctx) {
    ctx.waitUntil(syncDailyDownloads(env));
  },
};
