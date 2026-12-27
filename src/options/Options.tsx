import { useState, useEffect, useCallback, type FormEvent } from "react";
import { OnlineRelay } from "./OnlineRelay";
import { Banner, Button, Heading, Selector, Text } from "../ds";

interface Settings {
  defaultUnit: "px" | "rem" | "em";
}

const DEFAULT_SETTINGS: Settings = {
  defaultUnit: "px",
};

export function Options() {
  const [settings, setSettings] = useState<Settings>(DEFAULT_SETTINGS);
  const [message, setMessage] = useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);
  const [version, setVersion] = useState("");

  useEffect(() => {
    const manifest = chrome.runtime.getManifest();
    setVersion(manifest.version);

    chrome.storage.sync.get("defaultUnit", (result) => {
      setSettings({
        defaultUnit: result.defaultUnit || DEFAULT_SETTINGS.defaultUnit,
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
        <Button type="submit" variant="primary" label="Save" />
      </form>

      <OnlineRelay />
    </main>
  );
}
