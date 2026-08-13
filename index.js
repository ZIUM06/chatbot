const {setGlobalOptions} = require("firebase-functions");
const {onRequest} = require("firebase-functions/v2/https");
const {defineSecret} = require("firebase-functions/params");
const logger = require("firebase-functions/logger");

setGlobalOptions({maxInstances: 10});

const openRouterKeys = defineSecret("OPENROUTER_KEYS");
const openRouterEndpoint = "https://openrouter.ai/api/v1/chat/completions";
const defaultModel = "openrouter/auto";

const hotelAssistantPrompt = `
You are the SHMaaS AI hotel and hostel booking assistant for the TVET MARA Besut student accommodation website.

Stay focused on hotel, hostel, booking, account, website, room availability, check-in, check-out, facilities, contact, location, payment, booking status, signup, forgot password, and policy questions.

Known website facts:
- Students use this site to view hostel blocks, create an account, log in, and book one bed.
- Rooms have 6 beds each.
- Each student can book only 1 bed.
- The homepage shows 66 rooms available.
- Blocks include Block A, Block B1, Block B2, and Block C.
- Login is required before booking.
- Signup is available from the login modal by choosing Create account.
- Forgot password is available from the login form.
- No price is shown and no payment is charged in this system.
- Booking status should be checked after logging in to the student dashboard.
- For exact office phone, address, check-in dates, or urgent issues, guide users to the website Contact section or hostel management.

Answer politely, clearly, and briefly. If the user asks about unrelated topics, politely redirect them back to hotel or hostel support.
`.trim();

function sendJson(response, statusCode, payload) {
    response.status(statusCode).set({
        "Cache-Control": "no-store",
        "Content-Type": "application/json; charset=utf-8"
    }).send(payload);
}

function readOpenRouterApiKeys() {
    const rawKeys = openRouterKeys.value() || "";
    const matches = rawKeys.match(/sk-or-v1-[A-Za-z0-9_-]+/g);
    const keys = matches ? [...new Set(matches)] : [];

    if (!keys.length) {
        throw new Error("OpenRouter keys are not configured. Set the OPENROUTER_KEYS Firebase secret.");
    }

    return keys;
}

function sanitizeHistory(history) {
    if (!Array.isArray(history)) {
        return [];
    }

    return history
        .filter((entry) => entry && (entry.role === "user" || entry.role === "assistant") && typeof entry.content === "string")
        .slice(-12)
        .map((entry) => ({
            role: entry.role,
            content: entry.content.slice(0, 2000)
        }));
}

function shouldTryNextKey(statusCode) {
    return [401, 403, 429, 500, 502, 503, 504].includes(statusCode);
}

async function requestOpenRouterChat(apiKey, messages, origin) {
    return fetch(openRouterEndpoint, {
        method: "POST",
        headers: {
            "Authorization": `Bearer ${apiKey}`,
            "Content-Type": "application/json",
            "HTTP-Referer": origin || "https://shmaas-3a0c6.web.app",
            "X-Title": "SHMaaS Student Hostel Chatbot",
            "X-OpenRouter-Title": "SHMaaS Student Hostel Chatbot"
        },
        body: JSON.stringify({
            model: process.env.OPENROUTER_MODEL || defaultModel,
            messages,
            temperature: 0.35,
            max_tokens: 450
        })
    });
}

exports.chat = onRequest({
    cors: true,
    region: "asia-southeast1",
    secrets: [openRouterKeys]
}, async (request, response) => {
    try {
        if (request.method === "OPTIONS") {
            response.status(204).send("");
            return;
        }

        if (request.method !== "POST") {
            sendJson(response, 405, {error: "Method not allowed."});
            return;
        }

        const message = typeof request.body?.message === "string" ? request.body.message.trim() : "";

        if (!message) {
            sendJson(response, 400, {error: "Message is required."});
            return;
        }

        const apiKeys = readOpenRouterApiKeys();
        const messages = [
            {role: "system", content: hotelAssistantPrompt},
            ...sanitizeHistory(request.body?.history),
            {role: "user", content: message.slice(0, 2000)}
        ];
        const origin = request.get("origin") || request.get("referer") || "";
        let lastError = null;

        for (let index = 0; index < apiKeys.length; index += 1) {
            try {
                const openRouterResponse = await requestOpenRouterChat(apiKeys[index], messages, origin);

                if (!openRouterResponse.ok) {
                    const detail = await openRouterResponse.text();
                    lastError = new Error(`OpenRouter key ${index + 1} failed with ${openRouterResponse.status}: ${detail.slice(0, 220)}`);

                    if (shouldTryNextKey(openRouterResponse.status) && index < apiKeys.length - 1) {
                        continue;
                    }

                    throw lastError;
                }

                const data = await openRouterResponse.json();
                const reply = data && data.choices && data.choices[0] && data.choices[0].message
                    ? data.choices[0].message.content
                    : "";

                if (!reply) {
                    throw new Error("OpenRouter response did not include a reply.");
                }

                sendJson(response, 200, {reply});
                return;
            } catch (error) {
                lastError = error;

                if (index < apiKeys.length - 1) {
                    continue;
                }
            }
        }

        throw lastError || new Error("All OpenRouter API keys failed.");
    } catch (error) {
        logger.error("Chat endpoint error", {message: error.message});
        sendJson(response, 502, {
            error: "Sorry, I'm having trouble connecting right now. Please try again in a moment."
        });
    }
});
