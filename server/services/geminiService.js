const { GoogleGenerativeAI } = require("@google/generative-ai");

const {
  COMPLAINT_TYPES: types,
  COMPLAINT_PRIORITY: priorities,
} = require("../models/Complaint");
// Helper to convert local file information to a GoogleGenerativeAI.Part object
function fileToGenerativePart(filePath, mimeType) {
  return {
    inlineData: {
      data: filePath.toString("base64"),
      mimeType,
    },
  };
}

/**
 * Service to analyze complaint images using Gemini
 */
exports.analyzeComplaintImage = async (filePath, mimeType) => {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw Error("Image analysis unavailable");
  }

  try {
    const genAI = new GoogleGenerativeAI(apiKey);
    const candidateModels = [
      "gemini-2.0-flash",
      "gemini-1.5-pro",
      "gemini-2.5-flash",
      "gemini-pro-vision",
    ];

    const prompt = `
You are an expert municipal AI assistant for the "Urban-Resolve" complaint registration system.
Analyze the provided image of a city/infrastructure issue, and extract/classify the following details:
1. title: A concise, descriptive title for the complaint (e.g. "Overflowing Waste Bin", "Severe Pothole on Street", "Broken Streetlight").
2. description: A clear, factual description of what is seen in the image, specifying the nature of damage or issue.
3. type: Pick one category from ${JSON.stringify(types)}. If uncertain choose Other.
4. priority: The severity/criticality of the issue. Choose EXACTLY one of the following: ${JSON.stringify(priorities)}.
- "LOW": Aesthetic or minor issues (e.g. graffiti, light littering).
- "MEDIUM": Moderate issues that should be dealt with soon but aren't immediately dangerous.
- "HIGH": High urgency/disruption (e.g. blocked roads, power outages, large potholes).
- "CRITICAL": Direct hazard to public safety, life, or health (e.g. electrical fire hazard, main sewage burst, live wires).

The output must be returned strictly in JSON format matching the schema:
{
  "title": "string",
  "description": "string",

  "type": "string",
  "priority": "string"
}
`;

    const imgPart = fileToGenerativePart(filePath, mimeType);
    let result = null;
    let lastError = null;

    for (const modelName of candidateModels) {
      try {
        const modelConfig = { model: modelName };
        if (modelName !== "gemini-pro-vision") {
          modelConfig.generationConfig = {
            responseMimeType: "application/json",
          };
        }
        const model = genAI.getGenerativeModel(modelConfig);
        result = await model.generateContent([prompt, imgPart]);

        break;
      } catch (err) {
        lastError = err;
      }
    }

    if (!result) {
      throw lastError || new Error("All candidate Gemini models failed.");
    }

    const responseText = result.response.text();

    const parsed = JSON.parse(responseText);

    // Validate properties and format them so they match allowed options correctly
    const validatedType = types.includes(parsed.type) ? parsed.type : "Other";
    let validatedPriority = priorities.includes(parsed.priority?.toUpperCase())
      ? parsed.priority.toUpperCase()
      : "MEDIUM";

    return {
      title: parsed.title || "Reported Issue",
      description:
        parsed.description || "Issue identified from uploaded image.",

      type: validatedType,
      priority: validatedPriority,
    };
  } catch (error) {
    throw Error("Image analysis unavailable");
  }
};
