/**
 * ListMercadão — Extensão Tarefas Plus (v3).
 * Este script estende as funcionalidades base de tarefas, adicionando:
 * - Checklist automático (estilo Trello) com colapso
 * - Visões de Calendário e Painel
 * - Prioridades, Recorrências e Histórico
 * - Avisos Sonoros / Notificações
 */
'use strict';

const CAMPOS_PLUS = ['Etiqueta', 'Prioridade', 'Lembrete', 'Recorrencia'];
const visaoTarefas = { atual: 'quadro', mes: new Date().getMonth(), ano: new Date().getFullYear() };

/**
 * Retorna um array unificado com todas as tarefas, independente da coluna.
 */
function todasTarefas() {
    return ['pendente', 'andamento', 'concluida'].flatMap(c => tarefas[c] || []);
}

/**
 * Garante que propriedades novas existam em tarefas antigas (retrocompatibilidade).
 */
function normalizarTarefa(t) {
    t.checklist = Array.isArray(t.checklist) ? t.checklist : [];
    t.anexos = Array.isArray(t.anexos) ? t.anexos : [];
    t.historico = Array.isArray(t.historico) ? t.historico : [];
    t.etiqueta = t.etiqueta || '';
    t.prioridade = t.prioridade || 'media';
    t.lembrete = Number(t.lembrete) || 0;
    t.recorrencia = t.recorrencia || 'nenhuma';
    t.avisosEnviados = Array.isArray(t.avisosEnviados) ? t.avisosEnviados : [];
    return t;
}

function registrarHistorico(t, msg) {
    normalizarTarefa(t);
    t.historico.unshift({ data: new Date().toISOString(), texto: msg });
    t.historico = t.historico.slice(0, 80); // Limita o histórico a 80 itens
}

/**
 * Calcula o progresso e move a tarefa para a coluna correta automaticamente.
 */
function aplicarProgresso(t, p) {
    const a = encontrarTarefa(t.id);
    if (!a) return;
    t.progresso = Math.min(100, Math.max(0, Math.round(p)));
    const destino = t.progresso === 100 ? 'concluida' : t.progresso > 0 ? 'andamento' : 'pendente';
    
    if (a.coluna !== destino) {
        tarefas[a.coluna].splice(a.index, 1);
        tarefas[destino].push(t);
    }
}

/**
 * Mapeia campos do HTML para o objeto JavaScript e vice-versa.
 */
function camposParaTarefa(t, prefix) {
    CAMPOS_PLUS.forEach(c => {
        const el = document.getElementById(prefix + c);
        if (el) t[c.toLowerCase()] = c === 'Lembrete' ? Number(el.value) : el.value;
    });
}

function tarefaParaCampos(t, prefix) {
    CAMPOS_PLUS.forEach(c => {
        const el = document.getElementById(prefix + c);
        if (el) {
            el.value = t[c.toLowerCase()] ?? (c === 'Lembrete' ? 0 : c === 'Recorrencia' ? 'nenhuma' : c === 'Prioridade' ? 'media' : '');
        }
    });
}

// ============================================================================
// INTEGRAÇÃO COM O QUADRO ORIGINAL (Design Pattern: Decorator)
// Reescreve funções base do app.js para injetar comportamentos extras.
// ============================================================================

const carregarTarefasBase = carregarTarefas;
carregarTarefas = function() {
    carregarTarefasBase();
    todasTarefas().forEach(normalizarTarefa);
    atualizarTarefas();
};

const adicionarTarefaBase = adicionarTarefa;
adicionarTarefa = function() {
    const antes = new Set(todasTarefas().map(t => t.id));
    adicionarTarefaBase();
    const t = todasTarefas().find(x => !antes.has(x.id));
    if (t) {
        normalizarTarefa(t);
        camposParaTarefa(t, 'tarefa');
        registrarHistorico(t, 'Tarefa criada');
        salvarTarefas();
        atualizarTarefas();
        tarefaParaCampos({ etiqueta: '', prioridade: 'media', lembrete: 0, recorrencia: 'nenhuma' }, 'tarefa');
    }
};

const editarTarefaBase = editarTarefa;
editarTarefa = function(id) {
    editarTarefaBase(id);
    const a = encontrarTarefa(id);
    if (a) {
        normalizarTarefa(a.tarefa);
        tarefaParaCampos(a.tarefa, 'editTarefa');
        renderizarDetalhesTarefa();
    }
};

const salvarEdicaoTarefaBase = salvarEdicaoTarefa;
salvarEdicaoTarefa = function() {
    if (!tarefaEditando) return;
    const a = encontrarTarefa(tarefaEditando.id);
    if (!a) return;
    const t = a.tarefa;
    const anterior = t.prazo;
    camposParaTarefa(t, 'editTarefa');
    registrarHistorico(t, 'Dados da tarefa editados');
    if (anterior !== document.getElementById('editTarefaPrazo').value) t.avisosEnviados = [];
    salvarEdicaoTarefaBase();
};

const alterarProgressoBase = alterarProgressoTarefa;
alterarProgressoTarefa = function(id, v) {
    const a = encontrarTarefa(id);
    if (a) {
        normalizarTarefa(a.tarefa);
        // Se houver checklist, o progresso é calculado por ele, bloqueando a barra manual.
        if (a.tarefa.checklist.length) {
            mostrarToast('warning', 'O progresso é calculado pelo checklist.');
            atualizarTarefas();
            return;
        }
        registrarHistorico(a.tarefa, 'Progresso alterado para ' + v + '%');
        if (Number(v) === 100) registrarHistorico(a.tarefa, 'Tarefa concluída');
    }
    alterarProgressoBase(id, v);
};

const droppedBase = dropped;
dropped = function(ev) {
    const id = Number(ev.dataTransfer.getData('tarefaId'));
    const a = encontrarTarefa(id);
    if (a) {
        normalizarTarefa(a.tarefa);
        // Impede mover para "Concluída" se o checklist não estiver 100% completo.
        if (a.tarefa.checklist.length) {
            const destino = ev.currentTarget.id.replace('coluna-', '');
            if (destino === 'concluida' && a.tarefa.checklist.some(x => !x.feita)) {
                ev.preventDefault();
                mostrarToast('warning', 'Conclua o checklist antes de mover para Concluída.');
                return;
            }
        }
        registrarHistorico(a.tarefa, 'Movimentada no quadro');
    }
    droppedBase(ev);
};

// ============================================================================
// CHECKLIST, ANEXOS E HISTÓRICO (MODAL DE EDIÇÃO)
// ============================================================================

function renderizarDetalhesTarefa() {
    if (!tarefaEditando) return;
    const a = encontrarTarefa(tarefaEditando.id);
    if (!a) return;
    const t = normalizarTarefa(a.tarefa);

    const feitas = t.checklist.filter(x => x.feita).length;
    const totalCheck = t.checklist.length;
    const pctCheck = totalCheck > 0 ? Math.round((feitas / totalCheck) * 100) : 0;

    const checklistHeader = totalCheck > 0 ? `
        <div class="card-checklist-heading" style="margin-top:15px">
            <strong>Checklist</strong>
            <span>${feitas}/${totalCheck}</span>
        </div>
        <div class="checklist-progress-bar"><div class="checklist-progress-fill" style="width:${pctCheck}%"></div></div>
    ` : '';

    document.getElementById('checklistEditor').innerHTML = checklistHeader + t.checklist.map((x, i) => `
        <div class="task-inline">
            <label>
                <input type="checkbox" ${x.feita ? 'checked' : ''} onchange="marcarEtapa(${i},this.checked)"> ${escaparHtml(x.texto)}
            </label>
            <button type="button" class="btn-danger tarefa-btn" onclick="removerEtapa(${i})" aria-label="Remover etapa">×</button>
        </div>
    `).join('') || '<small>Adicione etapas para calcular o progresso automaticamente.</small>';

    document.getElementById('listaAnexos').innerHTML = t.anexos.map((x, i) => `<div class="task-inline"><a href="${x.dados}" download="${escaparHtml(x.nome)}">📎 ${escaparHtml(x.nome)}</a><button type="button" class="btn-danger tarefa-btn" onclick="removerAnexo(${i})">×</button></div>`).join('') || '<small>Nenhum anexo.</small>';
    document.getElementById('historicoTarefa').innerHTML = t.historico.slice(0, 20).map(x => `<p><small>${formatarPrazo(x.data)} — ${escaparHtml(x.texto)}</small></p>`).join('') || '<small>Sem alterações registradas.</small>';
}

function adicionarEtapa() {
    const el = document.getElementById('novaEtapa'), texto = el.value.trim();
    if (!texto || !tarefaEditando) return;
    const t = encontrarTarefa(tarefaEditando.id).tarefa;
    normalizarTarefa(t);
    t.checklist.push({ texto, feita: false });
    registrarHistorico(t, 'Etapa adicionada: ' + texto);
    recalcularChecklist(t);
    el.value = '';
    renderizarDetalhesTarefa();
}

function marcarEtapa(i, feita) {
    const t = encontrarTarefa(tarefaEditando.id).tarefa;
    t.checklist[i].feita = feita;
    registrarHistorico(t, (feita ? 'Etapa concluída: ' : 'Etapa reaberta: ') + t.checklist[i].texto);
    recalcularChecklist(t);
    if (t.progresso === 100) {
        registrarHistorico(t, 'Tarefa concluída');
        salvarTarefas();
    }
    renderizarDetalhesTarefa();
}

function removerEtapa(i) {
    const t = encontrarTarefa(tarefaEditando.id).tarefa;
    const [x] = t.checklist.splice(i, 1);
    registrarHistorico(t, 'Etapa removida: ' + x.texto);
    recalcularChecklist(t);
    renderizarDetalhesTarefa();
}

function adicionarEtapaNoCartao(id, input) {
    const a = encontrarTarefa(Number(id)); if (!a) return;
    const texto = input.value.trim(); if (!texto) return;
    const t = normalizarTarefa(a.tarefa);
    t.checklist.push({ texto, feita: false });
    registrarHistorico(t, 'Etapa adicionada: ' + texto);
    recalcularChecklist(t);
}

function marcarEtapaNoCartao(id, i, feita) {
    const a = encontrarTarefa(Number(id)); if (!a) return;
    const t = normalizarTarefa(a.tarefa), item = t.checklist[i]; if (!item) return;
    item.feita = feita;
    registrarHistorico(t, (feita ? 'Etapa concluída: ' : 'Etapa reaberta: ') + item.texto);
    if (t.checklist.length) aplicarProgresso(t, 100 * t.checklist.filter(x => x.feita).length / t.checklist.length);
    salvarTarefas(); atualizarTarefas();
}

function removerEtapaNoCartao(id, i) {
    const a = encontrarTarefa(Number(id)); if (!a) return;
    const t = normalizarTarefa(a.tarefa), [item] = t.checklist.splice(i, 1); if (!item) return;
    registrarHistorico(t, 'Etapa removida: ' + item.texto);
    aplicarProgresso(t, t.checklist.length ? 100 * t.checklist.filter(x => x.feita).length / t.checklist.length : 0);
    salvarTarefas(); atualizarTarefas();
}

function recalcularChecklist(t) {
    if (t.checklist.length) {
        aplicarProgresso(t, 100 * t.checklist.filter(x => x.feita).length / t.checklist.length);
    } else {
        aplicarProgresso(t, 0);
    }
    salvarTarefas(); atualizarTarefas();
    const progEl = document.getElementById('editTarefaProgresso');
    const progVal = document.getElementById('editTarefaProgressoValor');
    if (progEl && progVal) {
        progEl.value = t.progresso;
        progVal.textContent = t.progresso + '%';
    }
}

function anexarArquivoTarefa(input) {
    const f = input.files && input.files[0]; if (!f || !tarefaEditando) return;
    if (f.size > 1024 * 1024) { mostrarToast('error', 'Limite de 1 MB por arquivo.'); input.value = ''; return; }
    const reader = new FileReader();
    reader.onload = () => {
        const t = encontrarTarefa(tarefaEditando.id).tarefa;
        normalizarTarefa(t);
        t.anexos.push({ nome: f.name, dados: reader.result });
        registrarHistorico(t, 'Anexo adicionado: ' + f.name);
        try { salvarTarefas(); renderizarDetalhesTarefa(); } catch (e) {
            t.anexos.pop(); mostrarToast('error', 'Armazenamento cheio. Faça backup e libere espaço.');
        }
        input.value = '';
    };
    reader.readAsDataURL(f);
}

function removerAnexo(i) {
    const t = encontrarTarefa(tarefaEditando.id).tarefa;
    const [a] = t.anexos.splice(i, 1);
    registrarHistorico(t, 'Anexo removido: ' + a.nome);
    salvarTarefas(); renderizarDetalhesTarefa();
}

// ============================================================================
// VISUALIZAÇÃO DO QUADRO (RENDERIZAÇÃO)
// ============================================================================

const atualizarTarefasBase = atualizarTarefas;
atualizarTarefas = function() {
    atualizarTarefasBase();
    const filtro = (document.getElementById('filtroTarefas')?.value || '').toLocaleLowerCase('pt-BR');
    
    document.querySelectorAll('.tarefa-item').forEach(el => {
        const a = encontrarTarefa(Number(el.dataset.id));
        if (!a) return;
        const t = normalizarTarefa(a.tarefa);
        
        // Aplica o filtro de busca
        el.style.display = (t.titulo + ' ' + t.etiqueta).toLocaleLowerCase('pt-BR').includes(filtro) ? '' : 'none';
        
        // Prepara os Badges (Etiquetas, Prioridade, Recorrência, Anexos e Progresso do Checklist)
        const feitas = t.checklist.filter(x => x.feita).length;
        const totalCheck = t.checklist.length;
        const pctCheck = totalCheck > 0 ? Math.round((feitas / totalCheck) * 100) : 0;
        const badgeCheck = totalCheck > 0 ? `<span class="task-badge-check"><i class="fas fa-check-square"></i> ${feitas}/${totalCheck}</span>` : '';
        
        const h = document.createElement('div');
        h.className = 'task-badges';
        h.innerHTML = `
            <span class="task-tag">${escaparHtml(t.etiqueta || 'Sem etiqueta')}</span>
            <span class="task-priority priority-${t.prioridade}">${escaparHtml(t.prioridade)}</span>
            ${t.recorrencia !== 'nenhuma' ? '<span>🔁 ' + escaparHtml(t.recorrencia) + '</span>' : ''}
            ${t.anexos.length ? '<span>📎 ' + t.anexos.length + '</span>' : ''}
            ${badgeCheck}`;
        el.insertBefore(h, el.querySelector('.tarefa-progresso'));

        // Cria o bloco de checklist colapsável usando a tag nativa <details>
        const lista = document.createElement('details');
        lista.className = 'card-checklist';
        lista.innerHTML = `
            <summary>
                <div style="display:flex; align-items:center; gap:8px;">
                    <i class="fas fa-tasks"></i> Checklist
                </div>
                <span>${feitas}/${totalCheck}</span>
            </summary>
            <div class="checklist-content">
                ${totalCheck > 0 ? `<div class="checklist-progress-bar"><div class="checklist-progress-fill" style="width:${pctCheck}%"></div></div>` : ''}
                ${totalCheck > 0 ? `<div class="card-checklist-items">${t.checklist.map((x, i) => `
                    <label class="card-checklist-item">
                        <input type="checkbox" ${x.feita ? 'checked' : ''} onchange="marcarEtapaNoCartao(${t.id},${i},this.checked)">
                        <span>${escaparHtml(x.texto)}</span>
                        <button type="button" class="card-checklist-remove" aria-label="Remover ${escaparHtml(x.texto)}" onclick="event.preventDefault();event.stopPropagation();removerEtapaNoCartao(${t.id},${i})">×</button>
                    </label>
                `).join('')}</div>` : ''}
                <form class="card-checklist-add" onsubmit="event.preventDefault();adicionarEtapaNoCartao(${t.id},this.elements.etapa)">
                    <input name="etapa" type="text" placeholder="Adicionar item…" aria-label="Novo item do checklist">
                    <button type="submit" aria-label="Adicionar item">+</button>
                </form>
            </div>`;
        
        el.insertBefore(lista, el.querySelector('.tarefa-progresso'));
        
        // Desabilita a barra de progresso manual se houver checklist ativo
        if (t.checklist.length) {
            const range = el.querySelector('input[type=range]');
            if (range) {
                range.disabled = true;
                range.title = 'Progresso automático pelo checklist';
            }
        }
    });
    
    // Atualiza visualizações secundárias, se estiverem ativas
    if (visaoTarefas.atual === 'calendario') renderizarCalendario();
    if (visaoTarefas.atual === 'painel') renderizarPainel();
};

function mostrarVisaoTarefas(v) {
    visaoTarefas.atual = v;
    ['quadro', 'calendario', 'painel'].forEach(x => document.getElementById('visao' + x[0].toUpperCase() + x.slice(1)).style.display = x === v ? '' : 'none');
    atualizarTarefas();
}

function mudarMes(delta) {
    visaoTarefas.mes += delta;
    if (visaoTarefas.mes > 11) { visaoTarefas.mes = 0; visaoTarefas.ano++; }
    if (visaoTarefas.mes < 0) { visaoTarefas.mes = 11; visaoTarefas.ano--; }
    renderizarCalendario();
}

function renderizarCalendario() {
    const root = document.getElementById('visaoCalendario');
    const { mes, ano } = visaoTarefas;
    const primeiro = new Date(ano, mes, 1).getDay();
    const total = new Date(ano, mes + 1, 0).getDate();
    
    let out = `<div class="task-inline"><button class="btn-primary" onclick="mudarMes(-1)">◀</button><h3>${new Date(ano, mes, 1).toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' })}</h3><button class="btn-primary" onclick="mudarMes(1)">▶</button></div><div class="task-calendar">`;
    ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'].forEach(d => out += `<strong>${d}</strong>`);
    for (let i = 0; i < primeiro; i++) out += '<div></div>';
    
    for (let dia = 1; dia <= total; dia++) {
        const itens = todasTarefas().filter(t => t.prazo && new Date(t.prazo).getFullYear() === ano && new Date(t.prazo).getMonth() === mes && new Date(t.prazo).getDate() === dia);
        out += `<div class="task-day"><b>${dia}</b>${itens.map(t => `<button class="task-calendar-item" onclick="editarTarefa(${t.id})" title="${escaparHtml(t.titulo)}">${escaparHtml(t.titulo)}</button>`).join('')}</div>`;
    }
    root.innerHTML = out + '</div>';
}

function renderizarPainel() {
    const arr = todasTarefas();
    const total = arr.length;
    const completas = arr.filter(t => t.progresso >= 100).length;
    const atrasadas = arr.filter(t => t.prazo && t.progresso < 100 && new Date(t.prazo) < new Date()).length;
    const andamento = arr.filter(t => t.progresso > 0 && t.progresso < 100).length;
    const semana = arr.filter(t => t.historico?.some(h => h.texto.includes('concluíd') && Date.now() - new Date(h.data).getTime() < 7 * 864e5)).length;
    
    document.getElementById('visaoPainel').innerHTML = `
        <h3>📊 Produtividade</h3>
        <div class="task-stats">
            <div><b>${total}</b><span>Total</span></div>
            <div><b>${completas}</b><span>Concluídas</span></div>
            <div><b>${andamento}</b><span>Em andamento</span></div>
            <div><b>${atrasadas}</b><span>Atrasadas</span></div>
            <div><b>${semana}</b><span>Concluídas nos últimos 7 dias*</span></div>
        </div>
        <p>Conclusão geral: ${total ? Math.round(completas / total * 100) : 0}%</p>
        <div class="progresso-bar"><div class="progresso-fill" style="width:${total ? completas / total * 100 : 0}%"></div></div>
        <small>*Contagem disponível para tarefas com histórico de conclusão nesta versão.</small>`;
}

function exportarBackupTarefas() {
    const blob = new Blob([JSON.stringify({ versao: 3, tarefas }, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'listmercadao-tarefas-backup.json';
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

async function importarBackupTarefas(input) {
    const f = input.files?.[0]; if (!f) return;
    try {
        const data = JSON.parse(await f.text());
        const obj = data.tarefas;
        if (!obj || !['pendente', 'andamento', 'concluida'].every(c => Array.isArray(obj[c]))) throw Error('Formato inválido');
        if (!confirm('Restaurar backup substituirá todas as tarefas atuais. Continuar?')) return;
        tarefas = obj;
        todasTarefas().forEach(normalizarTarefa);
        salvarTarefas(); atualizarTarefas();
        mostrarToast('success', 'Backup restaurado.');
    } catch (e) {
        mostrarToast('error', 'Arquivo de backup inválido ou armazenamento insuficiente.');
    } finally {
        input.value = '';
    }
}

// ============================================================================
// RECORRÊNCIA E ALERTAS (VERIFICAÇÃO EM SEGUNDO PLANO)
// ============================================================================

function proximoPrazo(prazo, rec) {
    const d = new Date(prazo);
    if (rec === 'diaria') d.setDate(d.getDate() + 1);
    if (rec === 'semanal') d.setDate(d.getDate() + 7);
    if (rec === 'mensal') {
        const dia = d.getDate(); d.setDate(1); d.setMonth(d.getMonth() + 1);
        d.setDate(Math.min(dia, new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate()));
    }
    const pad = n => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function verificarRecorrencias() {
    let mudou = false;
    for (const t of [...todasTarefas()]) {
        normalizarTarefa(t);
        // Se a tarefa está concluída, é recorrente e ainda não gerou a próxima.
        if (t.progresso !== 100 || t.recorrencia === 'nenhuma' || t.recorrenciaGerada || !t.prazo) continue;
        
        const novo = {
            ...t, id: Date.now() + Math.floor(Math.random() * 100000),
            prazo: proximoPrazo(t.prazo, t.recorrencia),
            progresso: 0, checklist: t.checklist.map(x => ({ ...x, feita: false })),
            anexos: [...t.anexos], historico: [], avisosEnviados: [], alertaEnviado: false, dataCriacao: new Date().toISOString()
        };
        
        registrarHistorico(novo, 'Próxima ocorrência criada');
        t.recorrenciaGerada = true;
        registrarHistorico(t, 'Próxima ocorrência agendada');
        tarefas.pendente.push(novo);
        mudou = true;
    }
    if (mudou) { salvarTarefas(); atualizarTarefas(); }
}

const verificarAlertasBase = verificarAlertasTarefas;
verificarAlertasTarefas = function() {
    let mudou = false;
    for (const t of todasTarefas()) {
        normalizarTarefa(t);
        if (!t.prazo || !t.alerta || t.progresso >= 100) continue;
        
        const instante = new Date(t.prazo).getTime() - t.lembrete * 60000;
        if (!Number.isFinite(instante) || Date.now() < instante) continue;
        
        const chave = t.prazo + '-' + t.lembrete;
        if (t.avisosEnviados.includes(chave)) continue;
        
        t.avisosEnviados.push(chave);
        t.alertaEnviado = true;
        mudou = true;
        
        if ('Notification' in window && Notification.permission === 'granted') notificarTarefa(t);
        mostrarToast('warning', 'Lembrete: ' + t.titulo);
    }
    if (mudou) salvarTarefas();
    atualizarIndicadoresPrazo();
    verificarRecorrencias();
};

// Timer interno: só roda enquanto o app está ativo na tela (não é push em background real)
setInterval(verificarRecorrencias, 60000);