// frontend/app.js
const BACKEND_URL = 'https://swipematchgame.onrender.com'; // CHANGE THIS LATER FOR DEPLOYMENT!
let socket = null;
let sessionId = null;
let userRole = null;
let imageList = [];
let currentImageIndex = 0;
let totalImages = 0;

// --- DOM Elements ---
const lobbyScreen = document.getElementById('lobby-screen');
const swipeScreen = document.getElementById('swipe-screen');
const resultsScreen = document.getElementById('results-screen');
const gameIdDisplay = document.getElementById('game-id-display');
const cardContainer = document.getElementById('card-container');
const imageCounter = document.getElementById('image-counter');
const waitingMessage = document.getElementById('waiting-message');
const matchesContainer = document.getElementById('matches-container');

// --- Helper Functions ---
function switchScreen(screen) {
    document.querySelectorAll('.screen').forEach(s => s.classList.remove('active'));
    screen.classList.add('active');
}

function renderCard(image) {
    cardContainer.innerHTML = ''; 
    if (!image) return;

    const img = document.createElement('img');
    img.id = 'image-card';
    img.src = `${BACKEND_URL}${image.url}`;
    img.alt = `Image ${image.id}`;
    cardContainer.appendChild(img);
    imageCounter.textContent = `Image ${currentImageIndex + 1}/${totalImages}`;
}

// --- Socket & Game Flow Functions ---
function initializeSocket() {
    socket = io(BACKEND_URL);
    socket.on('connect', () => {
        console.log(`Connected with Socket ID: ${socket.id}`);
    });
    
    socket.on('game-ready', () => {
		gameIdDisplay.innerHTML = '';
        switchScreen(swipeScreen);
        renderCard(imageList[currentImageIndex]);
    });

    socket.on('game-finished', (data) => {
        showResults(data.sessionId);
    });

    socket.on('opponent-waiting', () => {
        waitingMessage.classList.remove('hidden');
    });
}

async function createGame() {
    try {
        const response = await fetch(`${BACKEND_URL}/api/session/create`, { method: 'POST' });
        const data = await response.json();
        sessionId = data.sessionId;
		gameIdDisplay.innerHTML = `
            <h2>Game ID: <strong>${sessionId}</strong></h2>
            <p>Share this code with your friend. Waiting for them to join...</p>
        `;
        gameIdDisplay.textContent = `Share this ID: ${sessionId}`;
        await joinGame(sessionId); 

    } catch (error) {
        alert('Could not create game. Check the server.');
    }
}

async function joinGame(id) {
    if (!socket || !socket.connected) {
        // Wait for socket to connect if not already
        await new Promise(resolve => {
            initializeSocket();
            socket.on('connect', resolve);
        });
    }
    
    try {
        const response = await fetch(`${BACKEND_URL}/api/session/join`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ sessionId: id, socketId: socket.id })
        });
        
        if (response.status === 403) return alert('Session is full!');
        
        const data = await response.json();
        sessionId = data.sessionId;
        userRole = data.userRole;
        totalImages = data.totalImages;
        imageList = data.images;
		
		gameIdDisplay.innerHTML = `
            <h2>Joined Game ID: <strong>${sessionId}</strong></h2>
            <p>Status: Waiting for both players to connect...</p>
        `;

        gameIdDisplay.textContent = `Joined Game ID: ${sessionId} as ${userRole}. Waiting...`;

    } catch (error) {
        alert('Could not join game. Invalid ID or server issue.');
    }
}

function handleSwipe(vote) {
    if (currentImageIndex >= totalImages) return;

    const currentImageId = imageList[currentImageIndex].id;

    // 1. Emit vote to server
    socket.emit('swipe-vote', {
        sessionId,
        imageId: currentImageId,
        vote: vote, 
        userRole
    });

    // 2. Animate and advance
    const card = document.getElementById('image-card');
    if (card) {
        const direction = vote === 'yes' ? '450px' : '-450px';
        card.style.transform = `translateX(${direction}) rotate(${vote === 'yes' ? '15deg' : '-15deg'})`;
    }

    setTimeout(() => {
        currentImageIndex++;
        if (currentImageIndex < totalImages) {
            renderCard(imageList[currentImageIndex]);
        } else {
            // Client is done, waiting for server to signal 'game-finished'
            cardContainer.innerHTML = '<h2>All done! Waiting for your friend...</h2>';
            imageCounter.textContent = 'Game Complete';
        }
    }, 500); 
}

async function showResults(id) {
    waitingMessage.classList.add('hidden');
    try {
        const response = await fetch(`${BACKEND_URL}/api/session/results/${id}`);
        const data = await response.json();
        
        matchesContainer.innerHTML = ''; 
        if (data.matches.length === 0) {
            matchesContainer.innerHTML = '<p>No matches found. Better luck next time!</p>';
        } else {
            data.matches.forEach(match => {
                const img = document.createElement('img');
                img.src = `${BACKEND_URL}${match.url}`;
                matchesContainer.appendChild(img);
            });
        }

        switchScreen(resultsScreen);

    } catch (error) {
        alert('Could not get results from the server.');
    }
}

// --- Event Listeners ---
initializeSocket();
document.getElementById('create-game-btn').addEventListener('click', createGame);
document.getElementById('join-game-btn').addEventListener('click', () => {
    const id = document.getElementById('join-id-input').value.trim().toUpperCase();
    if (id) {
        joinGame(id);
    } else {
        alert('Please enter a Game ID.');
    }
});
document.getElementById('swipe-left-btn').addEventListener('click', () => handleSwipe('no'));
document.getElementById('swipe-right-btn').addEventListener('click', () => handleSwipe('yes'));