import * as fs from "fs";
import * as os from "os";
import * as path from "path";

const dir = path.join(os.homedir(), ".gmcli");
const aliasesFile = path.join(dir, "aliases.json");
const currentFile = path.join(dir, "current");
export const commands = new Set(["search", "thread", "labels", "drafts", "send", "url"]);

export class Profiles {
	readonly aliases = new Map<string, string>();

	constructor() {
		if (!fs.existsSync(aliasesFile)) return;
		const data = JSON.parse(fs.readFileSync(aliasesFile, "utf8"));
		for (const [name, email] of Object.entries(data)) {
			if (
				!/^[a-z0-9][a-z0-9_-]*$/.test(name) ||
				commands.has(name) ||
				["accounts", "use", "current"].includes(name)
			) {
				throw new Error(`Invalid or reserved alias: ${name}`);
			}
			if (typeof email !== "string" || !/^[^@\s]+@[^@\s]+$/.test(email))
				throw new Error(`Invalid address for ${name}`);
			this.aliases.set(name, email);
		}
	}

	resolve(name: string): string {
		if (/^[^@\s]+@[^@\s]+$/.test(name)) return name;
		const email = this.aliases.get(name);
		if (!email) throw new Error(`Unknown account: ${name}`);
		return email;
	}

	current(): string {
		if (!fs.existsSync(currentFile)) throw new Error("Select an account with gmcli use <alias|email> first");
		return fs.readFileSync(currentFile, "utf8").trim();
	}

	use(email: string): void {
		// Pin the address, not the alias: editing aliases must never silently change the sender.
		fs.writeFileSync(currentFile, `${email}\n`, { mode: 0o600 });
	}

	addresses(saved: string[]): string[] {
		return [...new Set([...this.aliases.values(), ...saved])];
	}
}
