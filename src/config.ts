export interface Config {
  otbrUrl: string;
  haUrl: string;
  haToken: string;
  port: number;
}

export function loadConfig(): Config {
  return {
    otbrUrl: process.env.OTBR_URL || "http://homeassistant:8081",
    haUrl: process.env.HA_URL || "https://homeassistant:8123",
    haToken: process.env.HA_TOKEN || "",
    port: parseInt(process.env.PORT || "3000", 10),
  };
}
