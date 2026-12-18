// Check presence without printing credentials or sending a request to the provider.
const missing = ["OPENAI_API_KEY", "OPENAI_MODEL"].filter((name) => !process.env[name]?.trim());
if (missing.length) {
  console.error("Missing configuration for " + missing.join(", "));
  process.exitCode = 1;
} else {
  console.log("Model and API key are set. Access and billing have not been tested.");
}
