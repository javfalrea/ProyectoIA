const API_URL = 'http://localhost:3000';
let activeGroqId = null;
let activeGeminiId = null;

// Elementos DOM
let initialMenu, chatInterface, gameList, historyContainer, loadingSpinner, accionInput, sendButton;

document.addEventListener('DOMContentLoaded', () => {
    initialMenu = document.getElementById('initial-menu');
    chatInterface = document.getElementById('chat-interface');
    gameList = document.getElementById('game-list');
    historyContainer = document.getElementById('history-container');
    loadingSpinner = document.getElementById('loading-spinner');
    accionInput = document.getElementById('user-action-input');
    sendButton = document.getElementById('send-action-btn');

    document.getElementById('start-button').addEventListener('click', startNewGame);
    document.getElementById('back-to-menu').addEventListener('click', showMenu);
    sendButton.addEventListener('click', sendAction);
    
    showMenu();
});

function showMenu() {
    initialMenu.style.display = 'block';
    chatInterface.style.display = 'none';
    activeGroqId = null;
    activeGeminiId = null;
    loadGameList();
}

function showChat(groqId, geminiId) {
    initialMenu.style.display = 'none';
    chatInterface.style.display = 'block';
    activeGroqId = groqId;
    activeGeminiId = geminiId;
    document.getElementById('current-game-ids').textContent = `IDs: ${groqId} / ${geminiId}`;
    historyContainer.innerHTML = ''; 
}

// 1. Iniciar Nueva
async function startNewGame() {
    const prompt = document.getElementById('system-prompt-input').value;
    if (!prompt) return alert('Escribe un prompt');

    const startButton = document.getElementById('start-button');
    const originalText = startButton.textContent;
    
    startButton.disabled = true;
    startButton.textContent = "Generando mundo...";

    try {
        const res = await fetch(`${API_URL}/api/start-comparison`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ system_prompt: prompt })
        });
        const data = await res.json();
        
        await resumeGame(data.game_id_1, data.game_id_2);
        
    } catch (e) { 
        console.error(e); 
        alert('Error al crear partida'); 
    } finally {
        startButton.disabled = false;
        startButton.textContent = originalText;
        accionInput.focus();
    }
}

// 2. Reanudar
async function resumeGame(groqId, geminiId) {
    showChat(groqId, geminiId);
    if (!historyContainer.innerHTML) {
         historyContainer.innerHTML = '<p style="text-align:center; color:#666;">Cargando historial...</p>';
    }
    
    try {
        const res = await fetch(`${API_URL}/api/history/pair/${groqId}/${geminiId}`);
        const msgs = await res.json();
        renderHistory(msgs);
    } catch (e) { 
        console.error(e); 
        historyContainer.innerHTML = '<p>Error cargando historial</p>'; 
    }
}

// 3. Borrar
async function deleteGame(groqId, geminiId) {
    if(!confirm('¿Borrar esta aventura?')) return;
    await fetch(`${API_URL}/api/game/${groqId}/${geminiId}`, { method: 'DELETE' });
    loadGameList();
}

// 4. Enviar Acción
async function sendAction() {
    const text = accionInput.value;
    if (!text || !activeGroqId) return;

    accionInput.value = '';
    sendButton.disabled = true;
    accionInput.disabled = true;
    loadingSpinner.style.display = 'block';
    
    // Crear turno temporal
    const tempTurn = document.createElement('div');
    tempTurn.innerHTML = createTurnHTML({ role: 'user', content: text }, true);
    tempTurn.classList.add('temp-turn');
    historyContainer.appendChild(tempTurn);
    historyContainer.scrollTop = historyContainer.scrollHeight;

    try {
        const res = await fetch(`${API_URL}/api/send-action`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ game_id_1: activeGroqId, game_id_2: activeGeminiId, user_action: text })
        });
        const data = await res.json();
        
        // Eliminar el turno temporal
        tempTurn.remove();
        
        // Crear el turno definitivo
        const finalTurn = document.createElement('div');
        finalTurn.innerHTML = createTurnHTML({ 
            role: 'user', 
            content: text, 
            groq_response: data.response_ia1, 
            gemini_response: data.response_ia2 
        });
        historyContainer.appendChild(finalTurn);
        
    } catch (e) {
        console.error(e);
        tempTurn.innerHTML = '<p style="color:red">Error al recibir respuesta de las IAs</p>';
    } finally {
        sendButton.disabled = false;
        accionInput.disabled = false;
        loadingSpinner.style.display = 'none';
        accionInput.focus();
        historyContainer.scrollTop = historyContainer.scrollHeight;
    }
}

// 5. Listar Partidas
async function loadGameList() {
    gameList.innerHTML = 'Cargando...';
    try {
        const res = await fetch(`${API_URL}/api/games`);
        const games = await res.json();
        gameList.innerHTML = '';
        if (games.length === 0) gameList.innerHTML = '<p>No hay partidas guardadas.</p>';

        games.forEach(g => {
            const div = document.createElement('div');
            div.className = 'game-item';
            div.innerHTML = `
                <div class="game-info">
                    <strong>Aventura (ID ${g.groq_game_id}/${g.gemini_game_id})</strong><br>
                    <small>${g.system_prompt.substring(0, 60)}...</small><br>
                    <small>Turnos: ${Math.floor(g.total_messages)}</small>
                </div>
                <div class="game-actions">
                    <button class="resume-btn" onclick="resumeGame(${g.groq_game_id}, ${g.gemini_game_id})">Reanudar</button>
                    <button class="delete-btn" onclick="deleteGame(${g.groq_game_id}, ${g.gemini_game_id})">Borrar</button>
                </div>
            `;
            gameList.appendChild(div);
        });
    } catch (e) { gameList.innerHTML = '<p>Error conectando al servidor</p>'; }
}

// 6. Renderizado de Historia (CORREGIDO - LA CLAVE ESTÁ AQUÍ)
function renderHistory(messages) {
    historyContainer.innerHTML = '';
    
    // CORRECCIÓN: Agrupar mensajes por timestamp para eliminar duplicados
    const turnMap = new Map();
    
    messages.forEach(msg => {
        if (msg.role === 'system') return; // Ignorar system messages
        
        if (msg.role === 'user') {
            // Usar el contenido + timestamp como clave única para evitar duplicados
            const turnKey = `${msg.content}_${new Date(msg.created_at).getTime()}`;
            
            if (!turnMap.has(turnKey)) {
                turnMap.set(turnKey, {
                    content: msg.content,
                    timestamp: msg.created_at,
                    groq: null,
                    gemini: null
                });
            }
        } else if (msg.role === 'assistant') {
            // Buscar el último turno de usuario para asociar esta respuesta
            const turns = Array.from(turnMap.values());
            const lastTurn = turns[turns.length - 1];
            
            if (lastTurn) {
                if (msg.ia_provider === 'groq') {
                    lastTurn.groq = msg.content;
                } else if (msg.ia_provider === 'gemini') {
                    lastTurn.gemini = msg.content;
                }
            }
        }
    });
    
    // Renderizar todos los turnos
    turnMap.forEach(turn => {
        historyContainer.appendChild(createTurnNode(turn));
    });
    
    historyContainer.scrollTop = historyContainer.scrollHeight;
}

function createTurnNode(turn) {
    const div = document.createElement('div');
    div.innerHTML = createTurnHTML({ 
        role: 'user', 
        content: turn.content, 
        groq_response: turn.groq, 
        gemini_response: turn.gemini 
    });
    return div;
}

function createTurnHTML(data, loading = false) {
    const gResp = data.groq_response || (loading ? '...' : 'Esperando...');
    const gemResp = data.gemini_response || (loading ? '...' : 'Esperando...');
    
    const isAutoInstruction = data.content.includes('(Instrucción automática');
    const promptClass = isAutoInstruction ? 'system-prompt' : 'user-prompt';
    const displayRole = isAutoInstruction ? 'Inicio' : 'Tú';

    return `
        <div class="chat-turn">
            <div class="${promptClass}"><strong>${displayRole}</strong>: ${data.content}</div>
            <div class="ia-responses">
                <div class="ia-response groq-response">
                    <h4>🤖 Groq</h4>
                    <div>${formatText(gResp)}</div>
                </div>
                <div class="ia-response gemini-response">
                    <h4>✨ Gemini</h4>
                    <div>${formatText(gemResp)}</div>
                </div>
            </div>
        </div>
    `;
}

function formatText(text) {
    const escapedText = text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    return escapedText.replace(/\n/g, '<br>');
}