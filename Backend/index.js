const express = require('express');
const cors = require('cors');
const mysql = require('mysql2/promise'); 
require('dotenv').config(); 

const { Groq } = require('groq-sdk');
const { GoogleGenerativeAI, HarmCategory, HarmBlockThreshold } = require('@google/generative-ai');

const app = express();
app.use(cors()); 
app.use("/", express.static('../frontend')); 
app.use(express.json()); 
const PORT = process.env.PORT || 3000;

// --- Configuración de Clientes ---
const GROQ_KEY = process.env.GROQ_API_KEY;
const GEMINI_KEY = process.env.GEMINI_API_KEY;

if (!GROQ_KEY || !GEMINI_KEY) {
    console.error("FALTA UNA CLAVE DE API. Revisa el archivo .env.");
    process.exit(1);
}

const groq = new Groq({ apiKey: GROQ_KEY }); 
const genAI = new GoogleGenerativeAI(GEMINI_KEY);

const pool = mysql.createPool({
    host: process.env.DB_HOST,
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
    database: process.env.DB_NAME,
    waitForConnections: true,
    connectionLimit: 10,
    queueLimit: 0
});

// --- Instrucción obligatoria para el DM ---
const DM_PREFIX = "Actúa como un Dungeon Master. Narra siempre en tercera persona. Describe el mundo, las acciones y las consecuencias sin tomar decisiones por los jugadores. Presenta desafíos justos, controla a los NPC y mantén la coherencia del escenario. Adapta la aventura a lo que hagan los personajes e improvisa cuando sea necesario. ";


// ====================================================================
// --- ENDPOINTS ---
// ====================================================================

// 1. Iniciar Comparación
app.post('/api/start-comparison', async (req, res) => {
    const { system_prompt } = req.body;
    if (!system_prompt) return res.status(400).json({ error: 'system_prompt requerido' });

    const final_system_prompt = DM_PREFIX + system_prompt; 

    let conn;
    let groqId, geminiId;

    try {
        conn = await pool.getConnection();
        await conn.beginTransaction();

        // Crear Partidas
        const [g1] = await conn.execute("INSERT INTO games (ia_provider, system_prompt) VALUES (?, ?)", ['groq', final_system_prompt]);
        await conn.execute("INSERT INTO messages (game_id, role, content) VALUES (?, 'system', ?)", [g1.insertId, final_system_prompt]);

        const [g2] = await conn.execute("INSERT INTO games (ia_provider, system_prompt) VALUES (?, ?)", ['gemini', final_system_prompt]);
        await conn.execute("INSERT INTO messages (game_id, role, content) VALUES (?, 'system', ?)", [g2.insertId, final_system_prompt]);

        await conn.commit();
        
        groqId = g1.insertId;
        geminiId = g2.insertId;

    } catch (error) {
        if (conn) await conn.rollback();
        console.error(error);
        return res.status(500).json({ error: 'Error al crear partidas' });
    } finally {
        if (conn) conn.release();
    }

    // Forzar el primer turno automáticamente
    try {
        const startTrigger = "(Instrucción automática del sistema): Describe la situación inicial, el entorno, preséntate y pregunta qué quiero hacer.";
        
        // Guardar el mensaje de inicio en ambas partidas PRIMERO
        let conn2 = await pool.getConnection();
        await conn2.execute("INSERT INTO messages (game_id, role, content) VALUES (?, 'user', ?)", [groqId, startTrigger]);
        await conn2.execute("INSERT INTO messages (game_id, role, content) VALUES (?, 'user', ?)", [geminiId, startTrigger]);
        conn2.release();
        
        // Ahora procesar las respuestas SIN guardar el user_action de nuevo
        await Promise.all([
            getIAResponse(groqId, 'groq'),
            getIAResponse(geminiId, 'gemini')
        ]);

        res.status(201).json({ game_id_1: groqId, game_id_2: geminiId });
    } catch (error) {
        console.error("Error en el turno inicial:", error);
        res.status(201).json({ game_id_1: groqId, game_id_2: geminiId });
    }
});

// 2. Enviar Acción (TOTALMENTE REDISEÑADO)
app.post('/api/send-action', async (req, res) => {
    const { game_id_1, game_id_2, user_action } = req.body;
    if (!game_id_1 || !game_id_2 || !user_action) return res.status(400).json({ error: 'Faltan parámetros' });

    let conn;
    try {
        // PASO 1: Guardar el user_action en ambas partidas UNA SOLA VEZ
        conn = await pool.getConnection();
        await conn.execute("INSERT INTO messages (game_id, role, content) VALUES (?, 'user', ?)", [game_id_1, user_action]);
        await conn.execute("INSERT INTO messages (game_id, role, content) VALUES (?, 'user', ?)", [game_id_2, user_action]);
        conn.release();
        
        // PASO 2: Obtener respuestas de las IAs (sin guardar user_action de nuevo)
        const [response_ia1, response_ia2] = await Promise.all([
            getIAResponse(game_id_1, 'groq'),
            getIAResponse(game_id_2, 'gemini')
        ]);
        
        res.json({ response_ia1, response_ia2 });
    } catch (error) {
        console.error(error);
        res.status(500).json({ error: 'Error al procesar acción' });
    }
});

// 3. Listar Partidas
app.get('/api/games', async (req, res) => {
    try {
        const [games] = await pool.execute(`
            SELECT g_groq.id AS groq_game_id, g_gemini.id AS gemini_game_id, g_groq.system_prompt, 
            MAX(m.created_at) AS last_played, COUNT(m.id) / 2 AS total_messages 
            FROM games g_groq
            JOIN games g_gemini ON g_groq.system_prompt = g_gemini.system_prompt AND g_groq.id < g_gemini.id
            JOIN messages m ON g_groq.id = m.game_id 
            WHERE g_groq.ia_provider = 'groq' AND g_gemini.ia_provider = 'gemini'
            GROUP BY g_groq.id, g_gemini.id, g_groq.system_prompt
            ORDER BY last_played DESC
        `);
        res.json(games);
    } catch (error) {
        res.status(500).json({ error: 'Error al listar partidas' });
    }
});

// 4. Borrar
app.delete('/api/game/:groq_id/:gemini_id', async (req, res) => {
    const ids = [req.params.groq_id, req.params.gemini_id];
    try {
        await pool.execute("DELETE FROM messages WHERE game_id IN (?, ?)", ids);
        await pool.execute("DELETE FROM games WHERE id IN (?, ?)", ids);
        res.json({ message: 'Borrado exitoso' });
    } catch (error) {
        res.status(500).json({ error: 'Error al borrar' });
    }
});

// 5. Historial Combinado
app.get('/api/history/pair/:groq_id/:gemini_id', async (req, res) => {
    try {
        const [messages] = await pool.execute(`
            SELECT m.role, m.content, m.created_at, 
            COALESCE(m.ia_provider, g.ia_provider) as ia_provider 
            FROM messages m JOIN games g ON m.game_id = g.id
            WHERE m.game_id IN (?, ?) ORDER BY m.created_at ASC
        `, [req.params.groq_id, req.params.gemini_id]);
        res.json(messages);
    } catch (error) {
        console.error(error);
        res.status(500).json({ error: 'Error historial' });
    }
});

// ====================================================================
// --- FUNCIONES AUXILIARES (SEPARADAS) ---
// ====================================================================

// NUEVA FUNCIÓN: Solo obtiene la respuesta de la IA, NO guarda user_action
async function getIAResponse(game_id, provider) {
    let conn;
    try {
        conn = await pool.getConnection();
        
        // Leer Historial (que YA incluye el user_action recién guardado)
        const [rows] = await conn.execute("SELECT role, content FROM messages WHERE game_id = ? ORDER BY created_at ASC", [game_id]);
        
        let ai_content = "";

        // --- GROQ ---
        if (provider === 'groq') {
            const msgs = rows.map(r => ({ role: r.role, content: r.content }));
            const chat = await groq.chat.completions.create({ model: "llama-3.1-8b-instant", messages: msgs });
            ai_content = chat.choices[0].message.content;
        
        // --- GEMINI ---
        } else {
            const systemMsg = rows.find(r => r.role === 'system');
            const systemText = systemMsg ? systemMsg.content : "Eres un Dungeon Master.";
            
            const modelInstance = genAI.getGenerativeModel({ 
                model: "gemini-2.5-flash", 
                systemInstruction: systemText,
                safetySettings: [
                    { category: HarmCategory.HARM_CATEGORY_HARASSMENT, threshold: HarmBlockThreshold.BLOCK_NONE },
                    { category: HarmCategory.HARM_CATEGORY_HATE_SPEECH, threshold: HarmBlockThreshold.BLOCK_NONE },
                    { category: HarmCategory.HARM_CATEGORY_SEXUALLY_EXPLICIT, threshold: HarmBlockThreshold.BLOCK_NONE },
                    { category: HarmCategory.HARM_CATEGORY_DANGEROUS_CONTENT, threshold: HarmBlockThreshold.BLOCK_NONE },
                ]
            });

            const conversationHistory = rows
                .filter(r => r.role !== 'system') 
                .slice(0, -1) // Excluir el último mensaje (el user_action actual)
                .map(r => ({
                    role: r.role === 'assistant' ? 'model' : 'user',
                    parts: [{ text: r.content }]
                }));

            const lastUserMsg = rows[rows.length - 1].content;
            const chat = modelInstance.startChat({ history: conversationHistory });
            const result = await chat.sendMessage(lastUserMsg);
            ai_content = result.response.text();
        }
        
        // Guardar SOLO la respuesta de la IA
        await conn.execute(
            "INSERT INTO messages (game_id, role, content, ia_provider) VALUES (?, 'assistant', ?, ?)", 
            [game_id, ai_content, provider]
        );

        return ai_content;

    } catch (e) {
        console.error(`Error ${provider}:`, e);
        const errorDetail = e.response ? JSON.stringify(e.response) : e.message;
        const errMsg = `Error IA: ${errorDetail.substring(0, 100)}`;
        if (conn) {
            await conn.execute("INSERT INTO messages (game_id, role, content, ia_provider) VALUES (?, 'assistant', ?, ?)", [game_id, errMsg, provider]);
        }
        return errMsg;
    } finally {
        if (conn) conn.release();
    }
}

// FUNCIÓN ORIGINAL (Solo para el inicio automático)
async function processTurn(game_id, provider, user_action) {
    let conn;
    try {
        conn = await pool.getConnection();
        
        // Guardar user_action
        await conn.execute("INSERT INTO messages (game_id, role, content) VALUES (?, 'user', ?)", [game_id, user_action]);
        
        // Leer Historial
        const [rows] = await conn.execute("SELECT role, content FROM messages WHERE game_id = ? ORDER BY created_at ASC", [game_id]);
        
        let ai_content = "";

        // --- GROQ ---
        if (provider === 'groq') {
            const msgs = rows.map(r => ({ role: r.role, content: r.content }));
            const chat = await groq.chat.completions.create({ model: "llama-3.1-8b-instant", messages: msgs });
            ai_content = chat.choices[0].message.content;
        
        // --- GEMINI ---
        } else {
            const systemMsg = rows.find(r => r.role === 'system');
            const systemText = systemMsg ? systemMsg.content : "Eres un Dungeon Master.";
            
            const modelInstance = genAI.getGenerativeModel({ 
                model: "gemini-2.5-flash", 
                systemInstruction: systemText,
                safetySettings: [
                    { category: HarmCategory.HARM_CATEGORY_HARASSMENT, threshold: HarmBlockThreshold.BLOCK_NONE },
                    { category: HarmCategory.HARM_CATEGORY_HATE_SPEECH, threshold: HarmBlockThreshold.BLOCK_NONE },
                    { category: HarmCategory.HARM_CATEGORY_SEXUALLY_EXPLICIT, threshold: HarmBlockThreshold.BLOCK_NONE },
                    { category: HarmCategory.HARM_CATEGORY_DANGEROUS_CONTENT, threshold: HarmBlockThreshold.BLOCK_NONE },
                ]
            });

            const conversationHistory = rows
                .filter(r => r.role !== 'system') 
                .slice(0, -1) 
                .map(r => ({
                    role: r.role === 'assistant' ? 'model' : 'user',
                    parts: [{ text: r.content }]
                }));

            const chat = modelInstance.startChat({ history: conversationHistory });
            const result = await chat.sendMessage(user_action);
            ai_content = result.response.text();
        }
        
        // Guardar Respuesta IA
        await conn.execute(
            "INSERT INTO messages (game_id, role, content, ia_provider) VALUES (?, 'assistant', ?, ?)", 
            [game_id, ai_content, provider]
        );

        return ai_content;

    } catch (e) {
        console.error(`Error ${provider}:`, e);
        const errorDetail = e.response ? JSON.stringify(e.response) : e.message;
        const errMsg = `Error IA: ${errorDetail.substring(0, 100)}`;
        if (conn) await conn.execute("INSERT INTO messages (game_id, role, content, ia_provider) VALUES (?, 'assistant', ?, ?)", [game_id, errMsg, provider]);
        return errMsg;
    } finally {
        if (conn) conn.release();
    }
}

app.listen(PORT, () => console.log(`Server running on http://localhost:${PORT}`));