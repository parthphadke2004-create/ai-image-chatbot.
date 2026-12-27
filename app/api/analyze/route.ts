
import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";

export const runtime = "nodejs";

type OpenAIContent = {
  type?: string;
  text?: string;
};

type OpenAIOutput = {
  content?: OpenAIContent[];
};

type OpenAIResponse = {
  id?: string;
  status?: string;
  output_text?: string;
  output?: OpenAIOutput[];
  error?: {
    message?: string;
  };
};

export async function POST(request: NextRequest) {
  try {
    // 1. Get user's login token
    const authHeader = request.headers.get("authorization");
    const token = authHeader?.replace("Bearer ", "");

    if (!token) {
      return NextResponse.json(
        { error: "You must be logged in." },
        { status: 401 }
      );
    }

    // 2. Read request
    const body = await request.json();
    const { path, prompt } = body;

    if (!path) {
      return NextResponse.json(
        { error: "Image path is required." },
        { status: 400 }
      );
    }

    // 3. Check environment variables
    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const supabaseKey =
      process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
    const openaiKey = process.env.OPENAI_API_KEY;

    if (!supabaseUrl || !supabaseKey || !openaiKey) {
      return NextResponse.json(
        { error: "Environment variables are missing." },
        { status: 500 }
      );
    }

    // 4. Connect to Supabase
    const supabase = createClient(supabaseUrl, supabaseKey, {
      global: {
        headers: {
          Authorization: `Bearer ${token}`,
        },
      },
    });

    // 5. Verify user
    const { data: userData, error: authError } =
      await supabase.auth.getUser(token);

    if (authError || !userData.user) {
      return NextResponse.json(
        { error: "Invalid login session." },
        { status: 401 }
      );
    }

    // 6. Download uploaded image
    const { data: imageFile, error: imageError } =
      await supabase.storage
        .from("uploaded-images")
        .download(path);

    if (imageError || !imageFile) {
      console.error("Storage error:", imageError);

      return NextResponse.json(
        {
          error:
            imageError?.message || "Could not download image.",
        },
        { status: 400 }
      );
    }

    // 7. Validate image
    const mimeType = imageFile.type || "image/jpeg";

    if (!mimeType.startsWith("image/")) {
      return NextResponse.json(
        { error: "The uploaded file is not a valid image." },
        { status: 400 }
      );
    }

    // 8. Convert image to Base64
    const arrayBuffer = await imageFile.arrayBuffer();
    const base64 = Buffer.from(arrayBuffer).toString("base64");

    const imageUrl = `data:${mimeType};base64,${base64}`;

    // 9. Send image to OpenAI
    const openaiResponse = await fetch(
      "https://api.openai.com/v1/responses",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${openaiKey}`,
        },
        body: JSON.stringify({
          model: "gpt-4.1-mini",
          max_output_tokens: 1000,
          input: [
            {
              role: "user",
              content: [
                {
                  type: "input_text",
                  text:
                    typeof prompt === "string" && prompt.trim()
                      ? prompt.trim()
                      : "Describe this image clearly. Explain what it contains and identify important details.",
                },
                {
                  type: "input_image",
                  image_url: imageUrl,
                  detail: "auto",
                },
              ],
            },
          ],
        }),
      }
    );

    // 10. Read OpenAI response
    const aiData: OpenAIResponse = await openaiResponse.json();

    if (!openaiResponse.ok) {
      console.error("OpenAI API error:", aiData);

      return NextResponse.json(
        {
          error:
            aiData.error?.message || "OpenAI request failed.",
        },
        { status: openaiResponse.status }
      );
    }

    // 11. Extract generated text
    let result =
      typeof aiData.output_text === "string"
        ? aiData.output_text.trim()
        : "";

    // Fallback: extract text from output blocks
    if (!result && Array.isArray(aiData.output)) {
      result = aiData.output
        .flatMap((item) =>
          Array.isArray(item.content) ? item.content : []
        )
        .filter((item) => item.type === "output_text")
        .map((item) => item.text || "")
        .join("\n")
        .trim();
    }

    // 12. Log response details
    console.log("OpenAI response status:", aiData.status);
    console.log("OpenAI response ID:", aiData.id);
    console.log("AI result length:", result.length);

    if (!result) {
      console.error(
        "Empty AI response:",
        JSON.stringify(aiData, null, 2)
      );

      return NextResponse.json(
        {
          error:
            "OpenAI returned no text. Check the server terminal for response details.",
        },
        { status: 502 }
      );
    }

    // 13. Return successful result
    return NextResponse.json({
      result,
      kind: "image",
    });

  } catch (error) {
    console.error("Image analysis error:", error);

    return NextResponse.json(
      {
        error:
          error instanceof Error
            ? error.message
            : "Something went wrong while analysing the image.",
      },
      { status: 500 }
    );
  }
}
