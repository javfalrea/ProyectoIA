# 🧙‍♂️ Dungeon Master Comparator IA: El Grimorio de la Narración Digital 📜

## 🌟 Visión General del Proyecto

Este proyecto es un **Comparador de Modelos de Lenguaje Grandes (LLMs)** enfocado exclusivamente en la narrativa de fantasía, simulando una partida de rol al estilo **Dungeons & Dragons (D&D)**.

Permite al usuario (el Aventurero) introducir un *System Prompt* inicial (la ambientación y la misión) y luego comandos de acción. El sistema envía el mismo contexto y acción a dos IAs diferentes (**Gemini** y **Groq**), mostrando sus respuestas narrativas en paralelo para comparar su estilo, creatividad y coherencia como "Dungeon Masters" digitales.

El diseño (HTML/CSS) ha sido meticulosamente trabajado para evocar la estética de un **grimorio antiguo, un mapa del tesoro o un tomo de reglas**, haciendo que la experiencia sea inmersiva y temática.

---

## 🛠️ Tecnologías Utilizadas

* **Frontend:** HTML5, CSS3, JavaScript (Solo para la lógica de la interfaz y la comunicación).
* **Backend:** Node.js (se asume para manejar la comunicación con las APIs).
* **APIs de Modelos:** Gemini API y Groq API.
* **Diseño:** CSS3 avanzado (Flexbox, Sombras complejas, Fuentes temáticas como *Cinzel* y *Old Standard TT*) para una estética de fantasía épica y pergamino.

---

## 🚀 Características Principales

1.  **Doble Narrativa Paralela:** Cada turno, se obtienen y se muestran dos respuestas distintas, etiquetadas claramente como **Gemini** (Mística Púrpura) y **Groq** (Antiguo Oro).
2.  **Gestión de Partidas:** Permite iniciar, guardar y cargar múltiples sesiones, conservando la narrativa de cada "aventura" en el **Archivo del Gremio**.
3.  **Configuración Inicial (System Prompt):** El usuario define el mundo, las reglas y la misión al comienzo, asegurando que ambos DMs IA trabajen bajo las mismas directrices.
4.  **Diseño Inmersivo:**
    * **Pergamino:** El área de chat simula un pergamino enrollado (`#history-container`).
    * **Grabado:** Títulos y botones usan fuentes clásicas y efectos de sombra para simular grabados en metal y cuero.
    * **Cuero:** El fondo y la barra de entrada simulan la textura y el color del cuero envejecido.

---

## 🎨 Instalación y Uso

### Prerrequisitos

Necesitas tener **Node.js** instalado para ejecutar la lógica de la API y las claves de API funcionales para:
1.  **Gemini API**
2.  **Groq API**

### 1. Clonar el Repositorio

```bash
git clone [https://www.youtube.com/watch?v=eQMcIGVc8N0](https://www.youtube.com/watch?v=eQMcIGVc8N0)
cd dungeon-master-comparator