import { problem } from "@/lib/server/http";

/** Any API path that does not exist answers in JSON like the rest of the API, not with the site's HTML page. */
const notFound = () => problem(404, "There is no API here. The public endpoints are listed in /openapi.json.");
export { notFound as GET, notFound as POST, notFound as PUT, notFound as PATCH, notFound as DELETE };
