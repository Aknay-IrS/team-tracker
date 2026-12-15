import { errorResponse } from "@/lib/api/errors";

/** Any other /api/v1 path: JSON 404 (no auth needed to learn that an endpoint doesn't exist). */
const notFound = () => errorResponse(404, "not_found", "No such endpoint. See docs/api.md for the list.");

export { notFound as GET, notFound as POST, notFound as PATCH, notFound as PUT, notFound as DELETE };
