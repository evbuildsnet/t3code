import { describe, expect, it } from "vite-plus/test";

import { nextHostAccountChoices } from "./SourceControlAccountSettings.logic";

describe("nextHostAccountChoices", () => {
  it("keeps repository rules when reverting to the active host login", () => {
    const owners = { acme: "work" };
    const current = { "github.com": { enabled: true, account: "home", owners } };
    const cleared = nextHostAccountChoices(current, "github.com", { account: null });
    expect(cleared).toEqual({ "github.com": { enabled: true, owners } });
    expect(nextHostAccountChoices(cleared, "github.com", { owners: {} })).toEqual({});
  });

  it("pins an account, keeps other hosts, and drops a host back on the CLI defaults", () => {
    const other = { "ghe.acme.test": { enabled: false } };
    const pinned = nextHostAccountChoices(other, "github.com", { account: "work" });
    expect(pinned).toEqual({ ...other, "github.com": { enabled: true, account: "work" } });

    const disabled = nextHostAccountChoices(pinned, "github.com", { enabled: false });
    expect(disabled["github.com"]).toEqual({ enabled: false, account: "work" });

    expect(
      nextHostAccountChoices(disabled, "github.com", { enabled: true, account: null }),
    ).toEqual(other);
  });
});
