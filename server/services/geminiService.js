const { GoogleGenerativeAI } = require("@google/generative-ai");
const fs = require("fs");
const path = require("path");

// Valid professions
const professions = ["Electrician", "Plumber", "Cleaner", "Mechanic", "Other"];

// Problem options matching client/schema mapping
const problemOptions = {
  Electrician: ["Electric Shortage", "Lighting", "Power Outage", "Faulty Wiring", "Street Light Failure"],
  Plumber: ["Water Leakage", "Clogged Drain", "Broken Pipe", "Water Supply Issue", "Sewage Issue"],
  Cleaner: ["Garbage", "Street Cleaning", "Public Restroom Issue", "Waste Management", "Recycling Issue", "Garbage Collection", "Uncollected Debris"],
  Mechanic: ["Abandoned Vehicle", "Traffic Signal Issue", "Illegal Parking", "Road Damage", "Potholes", "Road Blockage"],
  Other: [
    "Tree Damage",
    "Park Maintenance",
    "Graffiti",
    "Vandalism",
    "Noise Complaint",
    "Air Quality",
    "Animal Control",
    "Pest Control",
    "Fire Hazard",
    "Health Hazard",
    "Safety",
    "Other"
  ]
};

const priorities = ["LOW", "MEDIUM", "HIGH", "CRITICAL"];

// Helper to convert local file information to a GoogleGenerativeAI.Part object
function fileToGenerativePart(filePath, mimeType) {
  return {
    inlineData: {
      data: Buffer.from(fs.readFileSync(filePath)).toString("base64"),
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
    console.warn("⚠️ GEMINI_API_KEY is not defined in the environment. Returning mock data for demonstration.");
    return getMockAnalysis();
  }

  try {
    const genAI = new GoogleGenerativeAI(apiKey);
    const candidateModels = ["gemini-2.0-flash", "gemini-1.5-pro", "gemini-2.5-flash", "gemini-pro-vision"];

    const prompt = `
You are an expert municipal AI assistant for the "Urban-Resolve" complaint registration system.
Analyze the provided image of a city/infrastructure issue, and extract/classify the following details:
1. title: A concise, descriptive title for the complaint (e.g. "Overflowing Waste Bin", "Severe Pothole on Street", "Broken Streetlight").
2. description: A clear, factual description of what is seen in the image, specifying the nature of damage or issue.
3. profession: This corresponds to the responsible department. It MUST be EXACTLY one of these values: ${JSON.stringify(professions)}.
4. type: The specific issue type. Check the categories and select EXACTLY one of the values mapped under the selected profession:
${JSON.stringify(problemOptions, null, 2)}
Make sure the selected 'type' is one of the valid options for the chosen 'profession'.
5. priority: The severity/criticality of the issue. Choose EXACTLY one of the following: ${JSON.stringify(priorities)}.
- "LOW": Aesthetic or minor issues (e.g. graffiti, light littering).
- "MEDIUM": Moderate issues that should be dealt with soon but aren't immediately dangerous.
- "HIGH": High urgency/disruption (e.g. blocked roads, power outages, large potholes).
- "CRITICAL": Direct hazard to public safety, life, or health (e.g. electrical fire hazard, main sewage burst, live wires).

The output must be returned strictly in JSON format matching the schema:
{
  "title": "string",
  "description": "string",
  "profession": "string",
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
          modelConfig.generationConfig = { responseMimeType: "application/json" };
        }
        const model = genAI.getGenerativeModel(modelConfig);
        result = await model.generateContent([prompt, imgPart]);
        console.log(`✅ Gemini classification succeeded using model: ${modelName}`);
        break;
      } catch (err) {
        console.warn(`⚠️ Model ${modelName} unavailable (${err.message.slice(0, 100)}...). Trying next candidate model...`);
        lastError = err;
      }
    }

    if (!result) {
      throw lastError || new Error("All candidate Gemini models failed.");
    }

    const responseText = result.response.text();
    console.log("Raw Gemini Response:", responseText);

    const parsed = JSON.parse(responseText);

    // Validate properties and format them so they match allowed options correctly
    let validatedProfession = professions.includes(parsed.profession) ? parsed.profession : "Other";
    let validTypesForProfession = problemOptions[validatedProfession] || [];
    let validatedType = validTypesForProfession.includes(parsed.type)
      ? parsed.type
      : (validTypesForProfession[0] || "Other");

    let validatedPriority = priorities.includes(parsed.priority?.toUpperCase())
      ? parsed.priority.toUpperCase()
      : "MEDIUM";

    return {
      title: parsed.title || "Reported Issue",
      description: parsed.description || "Issue identified from uploaded image.",
      profession: validatedProfession,
      type: validatedType,
      priority: validatedPriority
    };
  } catch (error) {
    console.error("❌ Gemini Call failure. Falling back to mock analysis:", error.message);
    return getMockAnalysis();
  }
};

function getMockAnalysis() {
  return {
    title: "Potentially Damaged Street Surface",
    description: "The image depicts a visual issue requiring department attention. (Mock classification)",
    profession: "Other",
    type: "Other",
    priority: "MEDIUM"
  };
}
