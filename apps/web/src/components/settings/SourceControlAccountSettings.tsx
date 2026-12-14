import { useAtomValue } from "@effect/atom-react";
import { Input } from "../ui/input";
import type { EnvironmentId, SourceControlProviderAuth } from "@t3tools/contracts";
import { EyeIcon, EyeOffIcon } from "lucide-react";
import { useState } from "react";
import { T, useGT, Var } from "gt-react";

import { useEnvironmentSettings } from "../../hooks/useSettings";
import { serverEnvironment } from "../../state/server";
import { useAtomCommand } from "../../state/use-atom-command";
import { Button } from "../ui/button";
import { Select, SelectItem, SelectPopup, SelectTrigger, SelectValue } from "../ui/select";
import { Switch } from "../ui/switch";
import {
  groupHostAccounts,
  nextHostAccountChoices,
  nextGitHubRules,
  type HostAccountGroup,
} from "./SourceControlAccountSettings.logic";
import {
  readHostCredentialSettings,
  type SourceControlDefinition,
  type SourceControlHostCredentials,
} from "@t3tools/client-runtime/source-control-clients";
import { redactedPlaceholder } from "./RedactedSensitiveText";

/** Sentinel select value for "follow the CLI's active login"; logins never contain spaces. */
const ACTIVE_ACCOUNT = "active cli account";

function RedactedLogin(props: {
  readonly account: string;
  readonly revealed: boolean;
  readonly label?: string;
  readonly onToggle?: () => void;
}) {
  const gt = useGT();
  const content = props.revealed ? (
    <span className="min-w-0 truncate font-mono text-2xs">{props.account}</span>
  ) : (
    <span className="min-w-0 truncate font-mono text-2xs">
      <span className="select-none blur-xs" aria-hidden>
        {redactedPlaceholder(props.account)}
      </span>
      <span className="sr-only">{props.label ?? gt`Hidden account`}</span>
    </span>
  );
  return props.onToggle ? (
    <button
      type="button"
      className="min-w-0 cursor-pointer rounded-sm text-left outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
      aria-label={
        props.revealed
          ? gt`Toggle source control account visibility: ${{ account: props.account }}`
          : gt`Toggle source control account visibility`
      }
      aria-pressed={props.revealed}
      onClick={props.onToggle}
    >
      {content}
    </button>
  ) : (
    content
  );
}

export function SourceControlAccountSettings({
  environmentId,
  definition,
  credentials,
  auth,
  onSaved,
}: {
  readonly environmentId: EnvironmentId;
  readonly definition: SourceControlDefinition;
  readonly credentials: SourceControlHostCredentials;
  readonly auth: SourceControlProviderAuth;
  readonly onSaved: () => void;
}) {
  const gt = useGT();
  const { hosts, tokens } = useEnvironmentSettings(environmentId, (settings) =>
    readHostCredentialSettings(settings, definition.kind),
  );
  const { label } = definition;
  const { cliName } = credentials;
  const updateSettings = useAtomCommand(serverEnvironment.updateSettings, {
    label: `save ${label} account settings`,
  });
  const canSave = useAtomValue(serverEnvironment.updateSettings.permissionAtom(environmentId));
  const [saving, setSaving] = useState(false);
  const [revealed, setRevealed] = useState(false);
  const groups = groupHostAccounts(auth.accounts ?? []);

  const save = async (host: string, change: Parameters<typeof nextHostAccountChoices>[2]) => {
    if (!canSave || saving) return false;
    setSaving(true);
    const result = await updateSettings({
      environmentId,
      input: {
        patch: {
          sourceControlHosts: {
            [definition.kind]: { hosts: nextHostAccountChoices(hosts, host, change) },
          },
        },
      },
    });
    setSaving(false);
    if (result._tag === "Success") onSaved();
    return result._tag === "Success";
  };

  if (groups.length === 0) {
    return (
      <p className="text-xs text-muted-foreground">
        <T>
          Sign in with{" "}
          <code className="rounded bg-muted px-1 py-px text-2xs">
            <Var>{credentials.loginCommand}</Var>
          </code>{" "}
          on the server host, then rescan to choose accounts here.
        </T>
      </p>
    );
  }

  return (
    <div className="grid gap-4">
      <div className="flex items-center justify-between gap-3">
        <p className="max-w-2xl text-xs leading-relaxed text-muted-foreground">
          <T>
            Choose which{" "}
            <code className="rounded bg-muted px-1 py-px text-2xs">
              <Var>{cliName}</Var>
            </code>{" "}
            login each <Var>{label}</Var> host uses, or turn a host off.
          </T>
        </p>
        <Button
          size="icon-xs"
          variant="ghost-muted"
          onClick={() => setRevealed((current) => !current)}
          aria-label={revealed ? gt`Hide ${{ label }} accounts` : gt`Reveal ${{ label }} accounts`}
          aria-pressed={revealed}
        >
          {revealed ? <EyeOffIcon /> : <EyeIcon />}
        </Button>
      </div>
      {groups.map((group) => {
        const choice = hosts[group.host];
        const enabled = choice?.enabled ?? true;
        const stalePin =
          choice?.account !== undefined && !group.selectable.includes(choice.account);
        const pinned = choice?.account !== undefined && !stalePin ? choice.account : ACTIVE_ACCOUNT;
        return (
          <div key={group.host} className="grid gap-2">
            <div className="flex items-center justify-between gap-3">
              <div className="min-w-0 space-y-0.5">
                <span className="text-xs font-medium text-foreground">{group.host}</span>
                {group.selectable.length === 1 && group.selectable[0] !== undefined ? (
                  <p className="flex min-w-0 items-center gap-1 text-xs text-muted-foreground">
                    <span>
                      <T>Signed in as</T>
                    </span>
                    <RedactedLogin
                      revealed={revealed}
                      account={group.selectable[0]}
                      onToggle={() => setRevealed((current) => !current)}
                    />
                  </p>
                ) : null}
              </div>
              <Switch
                checked={enabled}
                disabled={!canSave || saving}
                aria-label={gt`Use ${{ label }} on ${{ host: group.host }}`}
                onCheckedChange={(checked) => void save(group.host, { enabled: checked })}
              />
            </div>
            {group.selectable.length > 1 ? (
              <div className="flex items-center justify-between gap-3">
                <span className="text-xs text-muted-foreground">
                  <T>Account</T>
                </span>
                <div className="w-64 max-w-full">
                  <Select
                    value={pinned}
                    disabled={!canSave || saving || !enabled}
                    onValueChange={(value) => {
                      if (typeof value !== "string") return;
                      void save(group.host, {
                        account: value === ACTIVE_ACCOUNT ? null : value,
                      });
                    }}
                  >
                    <SelectTrigger
                      size="sm"
                      aria-label={gt`${{ label }} account for ${{ host: group.host }}`}
                    >
                      <SelectValue>
                        {(value: string) =>
                          value === ACTIVE_ACCOUNT ? (
                            <span className="flex min-w-0 items-center gap-1">
                              {group.activeAccount ? (
                                <T>
                                  Active <Var>{cliName}</Var> account (
                                  <RedactedLogin
                                    revealed={revealed}
                                    account={group.activeAccount}
                                  />
                                  )
                                </T>
                              ) : (
                                <T>
                                  Active <Var>{cliName}</Var> account
                                </T>
                              )}
                            </span>
                          ) : (
                            <RedactedLogin revealed={revealed} account={value} />
                          )
                        }
                      </SelectValue>
                    </SelectTrigger>
                    <SelectPopup align="end" alignItemWithTrigger={false}>
                      <SelectItem value={ACTIVE_ACCOUNT}>
                        <span className="flex min-w-0 items-center gap-1">
                          {group.activeAccount ? (
                            <T>
                              Active <Var>{cliName}</Var> account (
                              <RedactedLogin revealed={revealed} account={group.activeAccount} />)
                            </T>
                          ) : (
                            <T>
                              Active <Var>{cliName}</Var> account
                            </T>
                          )}
                        </span>
                      </SelectItem>
                      {group.selectable.map((account, index) => (
                        <SelectItem key={account} value={account}>
                          <RedactedLogin
                            revealed={revealed}
                            account={account}
                            label={gt`Account ${{ number: index + 1 }}`}
                          />
                        </SelectItem>
                      ))}
                    </SelectPopup>
                  </Select>
                </div>
              </div>
            ) : null}
            {definition.kind === "github" &&
            (group.selectable.length > 1 || choice?.owners || choice?.repositories) ? (
              <RepositoryAccounts
                group={group}
                rules={{ ...choice?.owners, ...choice?.repositories }}
                revealed={revealed}
                disabled={!canSave || saving || !enabled}
                overridden={Boolean(tokens[group.host]) || group.environmentVariable !== null}
                onChange={(key, account) => {
                  const kind = key.includes("/") ? "repositories" : "owners";
                  return save(group.host, {
                    [kind]: nextGitHubRules(choice?.[kind], key, account),
                  });
                }}
              />
            ) : null}
            {stalePin ? (
              <div className="flex items-center justify-between gap-3">
                <p className="text-xs text-warning">
                  <T>
                    The chosen login is no longer signed in, so the active <Var>{cliName}</Var>{" "}
                    login is used.
                  </T>
                </p>
                <Button
                  size="xs"
                  variant="outline"
                  disabled={!canSave || saving}
                  onClick={() => void save(group.host, { account: null })}
                >
                  <T>Use active login</T>
                </Button>
              </div>
            ) : null}
            {group.broken.map((entry) => (
              <p
                key={entry.account}
                className="flex min-w-0 flex-wrap items-center gap-1 text-xs text-muted-foreground/70"
              >
                {entry.error ? (
                  <T>
                    <RedactedLogin
                      revealed={revealed}
                      account={entry.account}
                      onToggle={() => setRevealed((current) => !current)}
                    />{" "}
                    <span>
                      can&apos;t be used: <Var>{entry.error}</Var>
                    </span>
                  </T>
                ) : (
                  <T>
                    <RedactedLogin
                      revealed={revealed}
                      account={entry.account}
                      onToggle={() => setRevealed((current) => !current)}
                    />{" "}
                    <span>
                      can&apos;t be used: <Var>{cliName}</Var> reports this login as invalid.
                    </span>
                  </T>
                )}
              </p>
            ))}
            {group.environmentVariable ? (
              <p className="text-xs text-warning">
                <T>
                  <Var>{group.environmentVariable}</Var> is set on the server, so it overrides the
                  account chosen here until it is unset.
                </T>
              </p>
            ) : null}
          </div>
        );
      })}
    </div>
  );
}

function RepositoryAccounts({
  group,
  rules,
  revealed,
  disabled,
  overridden,
  onChange,
}: {
  readonly group: HostAccountGroup;
  readonly rules: Readonly<Record<string, string>>;
  readonly revealed: boolean;
  readonly disabled: boolean;
  readonly overridden: boolean;
  readonly onChange: (key: string, account: string | null) => Promise<boolean>;
}) {
  const gt = useGT();
  const [draft, setDraft] = useState("");
  const target = draft.trim().toLowerCase();
  const valid =
    /^[a-z0-9][a-z0-9_-]*(?:\/[a-z0-9_.-]+)?$/u.test(target) && !Object.hasOwn(rules, target);
  const label = gt`Owner or owner/repository`;
  return (
    <div className="grid gap-2 border-t border-border pt-3">
      <p className="text-xs text-muted-foreground">
        {overridden
          ? gt`A token overrides these account rules.`
          : gt`A repository account takes priority over its owner’s account.`}
      </p>
      {[...Object.keys(rules).sort(), ""].map((key) => {
        const login = rules[key];
        return (
          <div key={key} className="flex items-center gap-2">
            <div className="min-w-0 flex-1 truncate font-mono text-xs">
              {key || (
                <Input
                  size="sm"
                  aria-label={label}
                  placeholder={label}
                  disabled={disabled}
                  value={draft}
                  onChange={(event) => setDraft(event.target.value)}
                />
              )}
            </div>
            <div className="w-48 max-w-[48%]">
              <Select<string>
                value={login ?? null}
                disabled={disabled || (!key && !valid)}
                onValueChange={async (value) => {
                  if (!value) return;
                  if (await onChange(key || target, value === ACTIVE_ACCOUNT ? null : value)) {
                    if (!key) setDraft("");
                  }
                }}
              >
                <SelectTrigger size="sm" aria-label={key || label}>
                  <SelectValue placeholder={gt`Account`}>
                    {() =>
                      login ? <RedactedLogin account={login} revealed={revealed} /> : gt`Account`
                    }
                  </SelectValue>
                </SelectTrigger>
                <SelectPopup align="end">
                  {group.selectable.map((account, index) => (
                    <SelectItem key={account} value={account}>
                      <RedactedLogin
                        account={account}
                        revealed={revealed}
                        label={gt`Account ${{ number: index + 1 }}`}
                      />
                    </SelectItem>
                  ))}
                  {key ? (
                    <SelectItem value={ACTIVE_ACCOUNT}>
                      <T>Remove</T>
                    </SelectItem>
                  ) : null}
                </SelectPopup>
              </Select>
            </div>
          </div>
        );
      })}
    </div>
  );
}
