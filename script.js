// ==========================================
// 0. LIMPEZA DE CACHE
// ==========================================
if (!localStorage.getItem('cache_limpo_v6')) {
    localStorage.clear();
    localStorage.setItem('cache_limpo_v6', 'true');
}

const btnPlay = document.getElementById('play-btn');
const tempoDisplay = document.getElementById('tempo-display');
const msgArea = document.getElementById('status-msg');
const btnSkip = document.getElementById('enviar-btn');
const inputChute = document.getElementById('chute');
const listaPesquisa = document.getElementById('lista-pesquisa');
const streakDisplay = document.getElementById('streak-display');
const btnNextRound = document.getElementById('next-round-btn');
const vibePlayPauseBtn = document.getElementById('vibe-play-pause-btn');
const spotifyLinkBtn = document.getElementById('spotify-link-btn');

// COLOQUE SEU CLIENT ID AQUI!
const CLIENT_ID = '035ea29d325b48a1af909c612380e63f';
const REDIRECT_URI = 'https://jgm-9832.github.io/meu-songless/';

// ==========================================
// 1. LOGIN
// ==========================================
function gerarStringAleatoria(tamanho) {
    const caracteres = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
    const valores = crypto.getRandomValues(new Uint8Array(tamanho));
    return valores.reduce((acc, x) => acc + caracteres[x % caracteres.length], "");
}

async function gerarDesafio(codigoVerificador) {
    const dados = new TextEncoder().encode(codigoVerificador);
    const hash = await window.crypto.subtle.digest('SHA-256', dados);
    return btoa(String.fromCharCode.apply(null, [...new Uint8Array(hash)])).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

async function fazerLoginSpotify() {
    const verificador = gerarStringAleatoria(64);
    window.localStorage.setItem('codigo_verificador', verificador);
    const desafio = await gerarDesafio(verificador);

    const parametros = new URLSearchParams({
        client_id: CLIENT_ID,
        response_type: 'code',
        redirect_uri: REDIRECT_URI,
        scope: 'user-library-read streaming user-read-email user-read-private user-modify-playback-state user-read-playback-state',
        code_challenge_method: 'S256',
        code_challenge: desafio
    });

    window.location.href = `https://accounts.spotify.com/authorize?${parametros.toString()}`;
}

async function trocarCodigoPorToken() {
    const urlParams = new URLSearchParams(window.location.search);
    const codigo = urlParams.get('code');

    if (codigo) {
        const verificador = window.localStorage.getItem('codigo_verificador');

        const resposta = await fetch('https://accounts.spotify.com/api/token', {
            method: 'POST',
            headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
            body: new URLSearchParams({
                client_id: CLIENT_ID,
                grant_type: 'authorization_code',
                code: codigo,
                redirect_uri: REDIRECT_URI,
                code_verifier: verificador
            })
        });

        const dados = await resposta.json();

        if (dados.access_token) {
            window.localStorage.setItem('spotify_token', dados.access_token);
            window.localStorage.setItem('spotify_token_exp', Date.now() + (dados.expires_in * 1000));
            window.history.replaceState({}, document.title, window.location.pathname);
            return dados.access_token;
        }
    }
    return null;
}

// ==========================================
// 2. INICIALIZAÇÃO (SEM MOTOR INVISÍVEL)
// ==========================================
let tokenDeAcesso = null;
let playlistReal = [];
let musicaAtual = null;
let deviceId = null;

async function iniciarJogo() {
    const tokenSalvo = window.localStorage.getItem('spotify_token');
    const tokenExp = window.localStorage.getItem('spotify_token_exp');

    if (tokenSalvo && tokenExp && Date.now() < parseInt(tokenExp)) {
        tokenDeAcesso = tokenSalvo;
    } else {
        tokenDeAcesso = await trocarCodigoPorToken();
    }

    if (!tokenDeAcesso) {
        if (msgArea) {
            msgArea.innerHTML = `<button onclick="fazerLoginSpotify()" style="background-color: #1DB954; color: #121212; border: none; padding: 10px 20px; border-radius: 20px; font-weight: bold; cursor: pointer;">🟢 Conectar com o Spotify</button>`;
        }
    } else {
        if (msgArea) msgArea.innerText = "✅ Autenticado! Procurando o seu app do Spotify...";
        buscarDispositivosAtivos();
    }
}

// O Jogo agora procura o App que tá aberto no seu PC/Celular
async function buscarDispositivosAtivos() {
    try {
        const resposta = await fetch('https://api.spotify.com/v1/me/player/devices', {
            headers: { 'Authorization': 'Bearer ' + tokenDeAcesso }
        });
        const dados = await resposta.json();

        if (dados.devices && dados.devices.length > 0) {
            // Pega o dispositivo que estiver ativo, senão pega o primeiro da lista
            let disp = dados.devices.find(d => d.is_active) || dados.devices[0];
            deviceId = disp.id;
            console.log("Conectado ao dispositivo:", disp.name);
            carregarMusicas();
        } else {
            if (msgArea) {
                msgArea.innerHTML = `⚠️ Abra o app do Spotify, dê play e pause numa música, e <button onclick="buscarDispositivosAtivos()" style="background-color: #1DB954; color: #121212; border: none; padding: 5px 10px; border-radius: 10px; cursor: pointer;">Clique Aqui</button>`;
            }
        }
    } catch (e) {
        if (msgArea) msgArea.innerText = "Erro ao buscar dispositivos.";
    }
}

// ==========================================
// 3. CARREGAR MÚSICAS de 50 em 50
// ==========================================
async function carregarMusicas() {
    // Tenta carregar do Cache primeiro
    const cacheKey = 'playlist_songless';
    const cacheSalvo = localStorage.getItem(cacheKey);
    if (cacheSalvo) {
        playlistReal = JSON.parse(cacheSalvo);
        sortearMusica();
        if (msgArea) msgArea.innerText = `🔥 ${playlistReal.length} músicas carregadas do cache!`;
        return;
    }

    try {
        let url = 'https://api.spotify.com/v1/me/tracks?limit=50';
        let musicasBrutas = [];
        let paginas = 0;
        let maximoDePaginas = 45; // 45 páginas x 50 músicas = até 2250 músicas

        if (msgArea) msgArea.innerText = "Baixando sua biblioteca completa...";

        while (url && paginas < maximoDePaginas) {
            const resposta = await fetch(url, { headers: { 'Authorization': 'Bearer ' + tokenDeAcesso } });

            if (resposta.status === 429) {
                console.log("Limite atingido, parando a busca...");
                break;
            }

            if (!resposta.ok) {
                throw new Error(`HTTP ${resposta.status} na página ${paginas + 1}`);
            }

            const dados = await resposta.json();
            const novasMusicas = (dados.items || [])
                .map(item => item && item.track)
                .filter(t => t && t.id);
            musicasBrutas = musicasBrutas.concat(novasMusicas);

            url = dados.next;
            paginas++;

            if (msgArea) msgArea.innerText = `Baixando... (${musicasBrutas.length} músicas encontradas)`;
            await new Promise(resolve => setTimeout(resolve, 200));
        }

        let mapaDeMusicas = new Map();
        musicasBrutas.forEach(m => mapaDeMusicas.set(m.id, m));
        playlistReal = Array.from(mapaDeMusicas.values());

        if (playlistReal.length > 0) {
            try {
                localStorage.setItem(cacheKey, JSON.stringify(playlistReal));
            } catch (errCache) {
                console.warn("Cache grande demais para o localStorage, seguindo sem salvar cache:", errCache);
            }
            sortearMusica();
            if (msgArea) msgArea.innerText = `🔥 Pronto! ${playlistReal.length} músicas na sua biblioteca!`;
        } else {
            if (msgArea) msgArea.innerText = "Nenhuma música encontrada na biblioteca.";
        }
    } catch (erro) {
        console.error("Erro ao buscar biblioteca:", erro);
        if (msgArea) msgArea.innerText = `Erro ao buscar biblioteca: ${erro.message || erro}`;
    }
}

// ==========================================
// FUNÇÃO DE SORTEIO INTELIGENTE (COM FILTRO)
// ==========================================
let filtroAtual = 'Todas'; // Guarda a categoria escolhida

function sortearMusica() {
    if (playlistReal.length > 0) {
        let listaFiltrada = playlistReal;

        // O Truque do ISRC (O CPF da música)
        if (filtroAtual === 'Brasileiras') {
            // Filtra só as que o código começa com BR
            listaFiltrada = playlistReal.filter(m => m.external_ids && m.external_ids.isrc && m.external_ids.isrc.startsWith('BR'));
        } else if (filtroAtual === 'Gringas') {
            // Filtra as que NÃO começam com BR
            listaFiltrada = playlistReal.filter(m => !m.external_ids || !m.external_ids.isrc || !m.external_ids.isrc.startsWith('BR'));
        }

        // Prevenção de erro: Se o filtro der vazio, usa a lista toda para não quebrar
        if (listaFiltrada.length === 0) listaFiltrada = playlistReal;

        let indiceSorteado = Math.floor(Math.random() * listaFiltrada.length);
        musicaAtual = listaFiltrada[indiceSorteado];
        console.log(`🤫 Sorteada [${filtroAtual}]: `, musicaAtual.name);
    }
}

// Aqui ligamos o jogo (uma vez só!)
iniciarJogo();

// ==========================================
// 4. LÓGICA DO JOGO
// ==========================================
let tempos = [1, 2, 4, 7, 11, 16];
let tentativaAtual = 0;
let tocando = false;
let jogoFinalizado = false;
let cronometro;
let streakCount = 0;

if (vibePlayPauseBtn) {
    vibePlayPauseBtn.addEventListener('click', async () => {
        if (tocando) {
            await pausarMusica();
            tocando = false;
            vibePlayPauseBtn.innerText = "▶️ Tocar";
        } else {
            try {
                await fetch(`https://api.spotify.com/v1/me/player/play?device_id=${deviceId}`, {
                    method: 'PUT',
                    headers: { 'Authorization': 'Bearer ' + tokenDeAcesso }
                });
                tocando = true;
                vibePlayPauseBtn.innerText = "⏸️ Pausar";
            } catch (e) {}
        }
    });
}

function atualizarStreak(ganhou) {
    if (ganhou) {
        streakCount++;
        if (streakDisplay) streakDisplay.style.color = '#1DB954';
    } else {
        streakCount = 0;
        if (streakDisplay) streakDisplay.style.color = '
