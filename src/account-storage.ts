import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import type { EmailAccount } from "./types.js";

const CONFIG_DIR = path.join(os.homedir(), ".gmcli");
const ACCOUNTS_FILE = path.join(CONFIG_DIR, "accounts.json");
const CREDENTIALS_FILE = path.join(CONFIG_DIR, "credentials.json");

export class AccountStorage {
	private accounts: Map<string, EmailAccount> = new Map();

	constructor() {
		this.ensureConfigDir();
		this.loadAccounts();
	}

	private ensureConfigDir(): void {
		if (!fs.existsSync(CONFIG_DIR)) {
			fs.mkdirSync(CONFIG_DIR, { recursive: true, mode: 0o700 });
		}
	}

	private loadAccounts(): void {
		if (fs.existsSync(ACCOUNTS_FILE)) {
			const data = JSON.parse(fs.readFileSync(ACCOUNTS_FILE, "utf8"));
			for (const account of data) {
				this.accounts.set(account.email, account);
			}
		}
	}

	private saveAccounts(): void {
		const temp = `${ACCOUNTS_FILE}.${process.pid}.tmp`;
		fs.writeFileSync(temp, JSON.stringify(Array.from(this.accounts.values()), null, 2), { mode: 0o600, flag: "wx" });
		fs.renameSync(temp, ACCOUNTS_FILE);
	}

	addAccount(account: EmailAccount): void {
		// Consent may have taken several minutes. Preserve other accounts added in the meantime.
		this.accounts.clear();
		this.loadAccounts();
		this.accounts.set(account.email, account);
		this.saveAccounts();
	}

	getAccount(email: string): EmailAccount | undefined {
		return this.accounts.get(email);
	}

	getAllAccounts(): EmailAccount[] {
		return Array.from(this.accounts.values());
	}

	deleteAccount(email: string): boolean {
		const deleted = this.accounts.delete(email);
		if (deleted) this.saveAccounts();
		return deleted;
	}

	hasAccount(email: string): boolean {
		return this.accounts.has(email);
	}

	setCredentials(clientId: string, clientSecret: string): void {
		fs.writeFileSync(CREDENTIALS_FILE, JSON.stringify({ clientId, clientSecret }, null, 2), { mode: 0o600 });
	}

	getCredentials(): { clientId: string; clientSecret: string } | null {
		if (!fs.existsSync(CREDENTIALS_FILE)) return null;
		try {
			return JSON.parse(fs.readFileSync(CREDENTIALS_FILE, "utf8"));
		} catch {
			return null;
		}
	}
}
