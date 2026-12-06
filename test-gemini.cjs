const API_KEY = process.env.GEMINI_API_KEY;
const BASE_URL =
  "https://generativelanguage.googleapis.com/v1beta";

async function testGemini() {
  if (!API_KEY) {
    console.error("API key is missing.");
    process.exitCode = 1;
    return;
  }

  const headers = {
    "x-goog-api-key": API_KEY,
    "Content-Type": "application/json"
  };

  // Test 1: List available models
  const response = await fetch(
    `${BASE_URL}/models?pageSize=100`,
    { headers }
  );

  const data = await response.json();

  if (!response.ok) {
    console.error("API key check failed:", response.status);
    console.error(data.error?.message);
    process.exitCode = 1;
    return;
  }

  console.log("Model listing successful.");

  const models = (data.models || []).filter(model =>
    model.supportedGenerationMethods?.includes("generateContent")
  );

  console.log("\nAvailable generation models:");
  models.forEach(model => console.log(model.name));

  // Test 2: Send a small generation request
  const model = models.find(m =>
    /flash/.test(m.name) &&
    !/image|audio|tts|live/.test(m.name)
  );

  if (!model) {
    console.error("No suitable Flash model found.");
    process.exitCode = 1;
    return;
  }

  console.log("\nTesting:", model.name);

  const result = await fetch(
    `${BASE_URL}/${model.name}:generateContent`,
    {
      method: "POST",
      headers,
      body: JSON.stringify({
        contents: [
          { parts: [{ text: "Reply with OK only." }] }
        ]
      })
    }
  );

  const output = await result.json();

  if (!result.ok) {
    console.error("Generation failed:", result.status);
    console.error(output.error?.message);
    process.exitCode = 1;
    return;
  }

  console.log("Gemini API is working!");
  console.log("Response:",
    output.candidates?.[0]?.content?.parts
      ?.map(p => p.text || "").join("")
  );
}

testGemini().catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});