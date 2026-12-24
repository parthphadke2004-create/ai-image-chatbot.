
import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";

export async function POST(request: NextRequest) {
  try {
    // 1. Get the user's login token
    const authHeader = request.headers.get("authorization");
    const token = authHeader?.replace("Bearer ", "");

    if (!token) {
      return NextResponse.json(
        { error: "You must be logged in." },
        { status: 401 }
      );
    }

    // 2. Read the request
    const body = await request.json();
    const { path, prompt } = body;

    if (!path) {
      return NextResponse.json(
        { error: "Image path is required." },
        { status: 400 }
      );
    }

    // 3. Connect to Supabase
    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const supabaseKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;

    if (!supabaseUrl || !supabaseKey || !process.env.OPENAI_API_KEY) {
      return NextResponse.json(
        { error: "Environment variables are missing." },
        { status: 500 }
      );
    }

    const supabase = createClient(supabaseUrl, supabaseKey, {
      global: {
        headers: {
          Authorization: `Bearer ${token}`,
        },
      },
    });

    // 4. Verify the user
    const { data: userData, error: authError } =
      await supabase.auth.getUser(token);

    if (authError || !userData.user) {
      return NextResponse.json(
        { error: "Invalid login session." },
        { status: 401 }
      );
    }

    // 5. Download image from uploaded-images bucket
    const { data: imageFile, error: imageError } =
      await supabase.storage
        .from("uploaded-images")
        .download(path);

    if (imageError || !imageFile) {
      console.error("Storage download error:", imageError);

      return NextResponse.json(
        {
          error:
            imageError?.message ||
            "Could not access the uploaded image. Check Storage permissions.",
        },
        { status: 400 }
      );
    }

    // 6. Convert image into base64
    const arrayBuffer = await imageFile.arrayBuffer();
    const base64 = Buffer.from(arrayBuffer).toString("base64");
    const mimeType = imageFile.type || "image/jpeg";
    const imageUrl = `data:${mimeType};base64,${base64}`;

    // 7. Ask OpenAI to analyse the image
    const openaiResponse = await fetch(
      "https://api.openai.com/v1/responses",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${process.env.OPENAI_API_KEY}`,
        },
        body: JSON.stringify({
          model: "gpt-4.1-mini",
          input: [
            {
              role: "user",
              content: [
                {
                  type: "input_text",
                  text:
                    prompt?.trim() ||
                    "Describe this image clearly. Explain what it contains and identify important details.",
                },
                {
                  type: "input_image",
                  image_url: imageUrl,
                },
              ],
            },
          ],
        }),
      }
    );

    const aiData = await openaiResponse.json();

    if (!openaiResponse.ok) {
      console.error("OpenAI error:", aiData);

      return NextResponse.json(
        {
          error: aiData.error?.message || "OpenAI request failed.",
        },
        { status: openaiResponse.status }
      );
    }

    // 8. Return AI response
    return NextResponse.json({
      result: aiData.output_text || "I could not analyse this image.",
      kind: "image",
    });

  } catch (error) {
    console.error("Image analysis error:", error);

    return NextResponse.json(
      { error: "Something went wrong while analysing the image." },
      { status: 500 }
    );
  }
}
