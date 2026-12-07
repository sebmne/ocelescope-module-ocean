import type { NextApiRequest, NextApiResponse } from "next";

export const config = {
	api: {
		bodyParser: false,
		responseLimit: false,
	},
};

const apiBase = process.env.EXTERNAL_API_BASE_URL ?? "http://localhost:8000";

// Passes the backend's events on to the browser. It stands in for `sseHandler` of
// @ocelescope/core 0.10.1, which leaves the error of its stream unhandled when the
// browser disconnects, e.g. on a reload: that stops `next dev`. Go back to it once
// it handles that error.
export default async function events(req: NextApiRequest, res: NextApiResponse) {
	const { sessionId } = req.query;
	const query = new URLSearchParams({
		session_id: typeof sessionId === "string" ? sessionId : "",
	});
	// Also while the backend has not answered yet.
	const disconnected = new AbortController();
	res.on("close", () => disconnected.abort());

	try {
		const backend = await fetch(`${apiBase}/sse?${query}`, {
			headers: { Accept: "text/event-stream" },
			signal: disconnected.signal,
		});
		if (!backend.ok || !backend.body) {
			res.status(502).end("The backend sends no events");
			return;
		}
		res.writeHead(200, {
			"Content-Type": "text/event-stream",
			"Cache-Control": "no-cache, no-transform",
			Connection: "keep-alive",
		});
		const events = backend.body.getReader();
		for (let next = await events.read(); !next.done; next = await events.read()) {
			res.write(next.value);
		}
		res.end();
	} catch (error) {
		// Either side may leave at any time.
		if (disconnected.signal.aborted) return;
		if (res.headersSent) {
			// The browser connects again by itself once its connection ends.
			res.end();
			return;
		}
		console.error("The backend's events cannot be reached:", error);
		res.status(502).end("The backend cannot be reached");
	}
}
