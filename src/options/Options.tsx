import { useState, useEffect, useCallback, type FormEvent } from "react";
import { OnlineRelay } from "./OnlineRelay";
import { Banner, Button, Heading, Selector, Text, TextInput } from "../ds";

interface Settings {
  defaultUnit: "px" | "rem" | "em";
  anthropicApiKey: string;
}

const DEFAULT_SETTINGS: Settings = {
  defaultUnit: "px",
  anthropicApiKey: "",
};

export function Options() {
  const [settings, setSettings] = useState<Settings>(DEFAULT_SETTINGS);
  const [message, setMessage] = useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);
  const [version, setVersion] = useState("");
  const [showApiKey, setShowApiKey] = useState(false);

  useEffect(() => {
    const manifest = chrome.runtime.getManifest();
    setVersion(manifest.version);

    chrome.storage.sync.get(["defaultUnit", "anthropicApiKey"], (result) => {
      setSettings({
        defaultUnit: result.defaultUnit || DEFAULT_SETTINGS.defaultUnit,
        anthropicApiKey: result.anthropicApiKey || DEFAULT_SETTINGS.anthropicApiKey,
      });
    });
  }, []);

  const handleSave = useCallback(() => {
    chrome.storage.sync.set(settings, () => {
      if (chrome.runtime.lastError) {
        setMessage({
          type: "error",
          text: `Failed to save: ${chrome.runtime.lastError.message}`,
        });
      } else {
        setMessage({ type: "success", text: "Settings saved successfully." });
      }
      setTimeout(() => setMessage(null), 3000);
    });
  }, [settings]);

  const save = <Button type="submit" variant="primary" label="Save" />;
  const submit = (e: FormEvent) => { e.preventDefault(); handleSave(); };

  return (
    <main className="pd-options">
      <header>
        <Heading level={1}>Chromo Design Settings</Heading>
        {version && <Text color="secondary">v{version}</Text>}
      </header>
      {message && <Banner status={message.type} title={message.text} />}

      <form className="pd-options__section" onSubmit={submit}>
        <Heading level={2}>Preferences</Heading>
        <Selector label="Default Unit" value={settings.defaultUnit} options={["px", "rem", "em"].map((u) => ({ value: u, label: u }))}
          onChange={(u) => setSettings((prev) => ({ ...prev, defaultUnit: u as Settings["defaultUnit"] }))} />
        {save}
      </form>

      <form className="pd-options__section" onSubmit={submit}>
        <Heading level={2}>AI Integration</Heading>
        <div className="pd-options__key">
          <TextInput label="Anthropic API Key" width="100%" type={showApiKey ? "text" : "password"} autoComplete="off" placeholder="sk-ant-..."
            value={settings.anthropicApiKey} onChange={(anthropicApiKey) => setSettings((prev) => ({ ...prev, anthropicApiKey }))} />
          <Button label={showApiKey ? "Hide API key" : "Show API key"} onClick={() => setShowApiKey((v) => !v)}>{showApiKey ? "Hide" : "Show"}</Button>
        </div>
        <Text color="secondary">Your API key is stored locally and never sent anywhere except Anthropic's API.</Text>
        {save}
      </form>

      <OnlineRelay />
    </main>
  );
}
