import { expect, test } from "bun:test";
import { campaignShell, SHELL_FILE, shellModule } from "../scripts/buildCampaignShell";

test("the site's campaign shell is the current email layout", async () => {
	const shell = await campaignShell();
	expect(await Bun.file(SHELL_FILE).text()).toBe(shellModule(shell));
	for (const mark of ["{{content}}", "{{preview}}", "{{token}}", "<!--unsubscribe-->", "<!--/unsubscribe-->"]) expect(shell.split(mark)).toHaveLength(2);
	expect(shell.replace(/<!--unsubscribe-->[\s\S]*<!--\/unsubscribe-->/, "")).not.toContain("nsubscribe");
});
