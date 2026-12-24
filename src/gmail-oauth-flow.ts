import { spawn } from "child_process";
import { randomBytes } from "crypto";
import { once } from "events";
import * as http from "http";
import type { AddressInfo } from "net";
import { CodeChallengeMethod, OAuth2Client } from "google-auth-library";
import { createInterface } from "readline/promises";

// Covers search, labels, drafts and sending without permanent deletion privileges.
const scope = "https://www.googleapis.com/auth/gmail.modify";
const timeout = 15 * 60 * 1000;

export async function verifyMailbox(client: OAuth2Client, expected: string): Promise<void> {
	const response = await client.request<{ emailAddress: string }>({
		url: "https://gmail.googleapis.com/gmail/v1/users/me/profile?fields=emailAddress",
		timeout: 15000,
	});
	if (response.data.emailAddress?.toLowerCase() !== expected.toLowerCase()) {
		throw new Error(`Gmail returned a different mailbox than ${expected}. No credentials saved.`);
	}
}

export class GmailOAuthFlow {
	constructor(
		private clientId: string,
		private clientSecret: string,
	) {}

	async authorize(email: string, manual = false): Promise<string> {
		const server = http.createServer();
		if (!manual) {
			server.listen(0, "127.0.0.1");
			await once(server, "listening");
		}
		const redirectUri = manual ? "http://localhost:1" : `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
		try {
			const client = new OAuth2Client({ clientId: this.clientId, clientSecret: this.clientSecret, redirectUri });
			const state = randomBytes(32).toString("hex");
			const { codeVerifier, codeChallenge } = await client.generateCodeVerifierAsync();
			const authUrl = client.generateAuthUrl({
				access_type: "offline",
				prompt: "consent",
				login_hint: email,
				scope,
				state,
				code_challenge: codeChallenge,
				code_challenge_method: CodeChallengeMethod.S256,
			});
			const exchange = async (callback: URL) => {
				if (
					callback.origin !== redirectUri ||
					callback.pathname !== "/" ||
					callback.searchParams.get("state") !== state
				) {
					throw new Error("Invalid OAuth redirect or state");
				}
				const code = callback.searchParams.get("code");
				if (!code || callback.searchParams.has("error")) throw new Error("Authorization cancelled");
				const { tokens } = await client.getToken({ code, codeVerifier });
				if (!tokens.refresh_token) throw new Error("Google did not return a refresh token");
				if (tokens.scope && !tokens.scope.split(" ").includes(scope))
					throw new Error("Gmail permission not granted");
				client.setCredentials(tokens);
				await verifyMailbox(client, email);
				return tokens.refresh_token;
			};
			if (manual) {
				console.error(
					`Open this URL and copy the resulting localhost redirect back into this terminal:\n${authUrl}`,
				);
				const rl = createInterface({ input: process.stdin, output: process.stderr });
				try {
					return await exchange(new URL(await rl.question("Paste redirect URL: ")));
				} finally {
					rl.close();
				}
			}
			console.error(`Opening Google consent for ${email}...`);
			return await new Promise<string>((resolve, reject) => {
				const timer = setTimeout(() => reject(new Error("Authorization timed out")), timeout);
				server.once("close", () => clearTimeout(timer));
				let pending = false;
				server.on("request", async (req, res) => {
					res.setHeader("Cache-Control", "no-store");
					res.setHeader("Content-Type", "text/plain; charset=utf-8");
					res.setHeader("Referrer-Policy", "no-referrer");
					const callback = req.url && URL.canParse(req.url, redirectUri) ? new URL(req.url, redirectUri) : null;
					if (
						pending ||
						req.method !== "GET" ||
						callback?.origin !== redirectUri ||
						callback.pathname !== "/" ||
						callback.searchParams.get("state") !== state
					) {
						res.writeHead(400).end("Invalid callback");
						return;
					}
					pending = true;
					try {
						const token = await exchange(callback);
						res.end(`Gmail verified for ${email}. You can close this tab.`);
						resolve(token);
					} catch (error) {
						res.writeHead(400).end("Authorization failed. See gmcli for details.");
						reject(error);
					}
				});
				const opener =
					process.env.GMCLI_BROWSER ||
					(process.platform === "darwin" ? "open" : process.platform === "win32" ? "explorer.exe" : "xdg-open");
				const child = spawn(opener, [authUrl], { detached: true, stdio: "ignore" });
				child.on("error", () => reject(new Error("Cannot open browser. Set GMCLI_BROWSER or use --manual.")));
				child.on("exit", (code) => {
					if (code) console.error(`Open this URL to continue:\n${authUrl}`);
				});
				child.unref();
			});
		} finally {
			if (server.listening) server.close();
		}
	}
}
