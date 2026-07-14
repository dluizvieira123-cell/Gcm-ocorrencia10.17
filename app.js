/* ================= Estado ================= */
let occurrences = [];      // Boletins de Ocorrência (B.O.)
let aos = [];               // Autos de Ocorrência (A.O.)
let relatorios = [];        // Relatórios Diários
let vistorias = [];         // Vistorias de Vtr
let rondas = [];             // Rondas Predeterminadas (checklist de próprios públicos)
let rondaAssinaturas = {};   // localId -> dataURL do visto assinado na tela
let rondaExtraItens = [];    // {id, nome} — locais adicionados manualmente na aba "Ronda Extra"
let rondaExtraSeq = 0;       // contador para gerar ids únicos dos locais extras
let rondaRegioesAtivas = new Set(); // regiões/categorias marcadas como ativas nesta ronda — agora é possível marcar mais de uma região (e a Ronda Extra) na mesma ronda, sem perder o que já foi marcado ao trocar de região
let rondaPreservarEstadoAoRenderizar = false; // true só no instante em que estamos restaurando um rascunho salvo automaticamente, para o renderRondaForm não zerar o estado que acabamos de montar
let rondaContinuandoDeRascunho = false; // true enquanto a ronda aberta veio de um rascunho em andamento (para mostrar o aviso/atalho de descartar no topo do formulário)
let rondaSubmetendo = false; // true só durante o processo de submitRonda(), para não recriar o rascunho automático logo após o registro ser salvo com sucesso
let rondaIgnorarProximoSalvamento = false; // true só ao cancelar a edição de um registro de ronda já salvo, para não apagar por engano um rascunho automático de outra ronda nova que já existisse
let sigModalLocalId = null;  // id do próprio sendo assinado no momento (modal aberto)
let sigDrawing = false;
let envolvidoAssinaturas = {}; // id do envolvido (na sessão do formulário) -> dataURL da assinatura
let envSigModalId = null;      // id do envolvido sendo assinado no momento (modal aberto)
let envSigDrawing = false;
let currentView = 'bo_form';
let detailId = null;
let detailType = 'bo';
let envolvidos = []; envolvidoAssinaturas = {};
let envolvidoSeq = 0;
let editingId = null;      // id do registro sendo editado (null = registro novo)
let editingType = null;    // 'ao' | 'bo' | 'rel' | 'vist'
let editingAtendimentoIndex = null; // índice do atendimento sendo editado dentro de um plantão
let editAtendimentoPlantaoId = null; // id do plantão (A.O.) cujo atendimento está sendo editado — funciona mesmo com o plantão já encerrado
let formPrefill = null;    // dados para preencher o formulário ao editar
let quickPrefillType = null; // tipo usado ao "abrir novo A.O." em sequência (não é edição)
let quickPrefillData = null;
let aoSubView = null; // null | 'novoAtendimento' | 'encerrar' — sub-tela dentro do plantão aberto

let currentUnit = (typeof localStorage!=='undefined' && localStorage.getItem('gcm_unit')) || 'principal'; // 'principal' | 'auxiliar' — qual viatura/guarnição está registrando agora

/* plantão/relatório em aberto: guardado por unidade (VTR Principal / VTR Auxiliar) para que abrir
   ou encerrar plantão numa viatura nunca afete o plantão em aberto da outra. Migra automaticamente
   a chave antiga (sem sufixo de unidade) para a VTR Principal, para não perder o estado já salvo. */
function loadUnitScopedId(baseKey, unit){
  try{
    const scoped = localStorage.getItem(baseKey+'_'+unit);
    if(scoped !== null) return scoped ? Number(scoped) : null;
    if(unit==='principal'){
      const legacy = localStorage.getItem(baseKey);
      return legacy ? Number(legacy) : null;
    }
    return null;
  }catch(e){ return null; }
}
function saveUnitScopedId(baseKey, unit, id){
  try{
    const key = baseKey+'_'+unit;
    if(id) localStorage.setItem(key, String(id));
    else localStorage.removeItem(key);
  }catch(e){}
}
let plantaoAbertoIdStore = { principal: loadUnitScopedId('plantaoAbertoId','principal'), auxiliar: loadUnitScopedId('plantaoAbertoId','auxiliar') };
let plantaoAbertoId = plantaoAbertoIdStore[currentUnit];
let relSubView = null; // null | 'encerrar' — sub-tela dentro do relatório diário aberto
let fechamentoNumeros = [];        // lista de números de fechamento já adicionados nesta sessão de consulta
let fechamentoResultados = [];     // array acumulado de {type, record} de todos os números adicionados
let relAbertoIdStore = { principal: loadUnitScopedId('relAbertoId','principal'), auxiliar: loadUnitScopedId('relAbertoId','auxiliar') };
let relAbertoId = relAbertoIdStore[currentUnit];
let relAssinaturas = {}; // key ('encarregado'|'motorista'|'comando') -> dataURL, do relatório em edição/encerramento
let relSigModalKey = null;
let relSigDrawing = false;
const REL_SIG_SLOTS = [
  {key:'encarregado', label:'Encarregado'},
  {key:'motorista', label:'Motorista'},
  {key:'comando', label:'Comando'}
];
let recognition = null;
let isListening = false;
let vozParadaManual = false;

const EQUIPES = ['Alpha','Bravo','Charlie','Delta'];
const VTRS = ['20009','20010','20011'];
let equipeAtual = (typeof localStorage!=='undefined' && localStorage.getItem('equipeAtual')) || '';

const CHECK_ITENS = [
  {id:'pneus', label:'Pneus'},
  {id:'oleo', label:'Nível de óleo'},
  {id:'freios', label:'Freios'},
  {id:'docs', label:'Documentação do veículo'},
  {id:'extintor', label:'Extintor de incêndio'},
  {id:'sinalizacao', label:'Sinalização / giroflex'},
  {id:'radio', label:'Rádio comunicador'},
  {id:'limpeza', label:'Limpeza / conservação'},
  {id:'farois', label:'Faróis'},
  {id:'setas', label:'Setas'},
  {id:'luzFreio', label:'Luz de freio'},
  {id:'luzRe', label:'Luz de ré'},
  {id:'sirene', label:'Sirene'}
];

/* ================= Próprios públicos municipais — Ronda Predeterminada =================
   Lista de partida montada a partir de fontes públicas (site da Prefeitura de Matão, Câmara
   Municipal e cadastro de escolas do Censo Escolar/INEP). Não existe um cadastro único e
   completo de "próprios municipais" disponível publicamente, então esta lista é um ponto de
   partida: revise, complete e ajuste os nomes/endereços com a administração da GCM/Prefeitura
   conforme necessário. Para adicionar, remover ou corrigir itens, edite o array abaixo. */
const LOCAIS_RONDA = [
  {id:1, categoria:'Outros', nome:'Aeródromo (Aeroporto)', endereco:''},
  {id:2, categoria:'Outros', nome:'CAJU Piscina', endereco:''},
  {id:3, categoria:'Esporte', nome:'Campo Futebol do Toriba', endereco:''},
  {id:4, categoria:'Esporte', nome:'Campo Futebol S. L. do Turvo', endereco:''},
  {id:5, categoria:'Esporte', nome:'Campo Futebol V. Pereira', endereco:''},
  {id:6, categoria:'Esporte', nome:'Campo Fut. (Proj. Bom de Bola)', endereco:''},
  {id:7, categoria:'Outros', nome:'Canil', endereco:''},
  {id:8, categoria:'Outros', nome:'Casa da Agricultura', endereco:''},
  {id:9, categoria:'Outros', nome:'Casa Pipa', endereco:''},
  {id:10, categoria:'Educação', nome:'C.E.C. (Centro)', endereco:''},
  {id:11, categoria:'Educação', nome:'CEC - Centro', endereco:''},
  {id:12, categoria:'Outros', nome:'Cemitério Municipal', endereco:''},
  {id:13, categoria:'Assistência Social', nome:'Centro Convivência do Idoso', endereco:''},
  {id:14, categoria:'Outros', nome:'Compl. da Matinha do Bosque', endereco:''},
  {id:15, categoria:'Outros', nome:'Complexo do CEU', endereco:''},
  {id:16, categoria:'Esporte', nome:'Conjunto Poliesportivo', endereco:''},
  {id:17, categoria:'Esporte', nome:'Conjunto Poliesportivo (Manhã)', endereco:''},
  {id:18, categoria:'Esporte', nome:'Conjunto Poliesportivo e Pq. Ecológico', endereco:''},
  {id:19, categoria:'Assistência Social', nome:'CRAS do IV Centenário', endereco:''},
  {id:20, categoria:'Assistência Social', nome:'CREAS – Monte Carlo', endereco:''},
  {id:21, categoria:'Educação', nome:'Creche Azulville/Imperador', endereco:''},
  {id:22, categoria:'Educação', nome:'Creche Parque Aliança', endereco:''},
  {id:23, categoria:'Educação', nome:'E.M. Adelino Bordignon', endereco:''},
  {id:24, categoria:'Educação', nome:'EMEF Fazenda Tamanduá', endereco:''},
  {id:25, categoria:'Educação', nome:'EMEF Nova Cidade', endereco:''},
  {id:26, categoria:'Educação', nome:'EMEF São Lourenço do Turvo', endereco:''},
  {id:27, categoria:'Educação', nome:'EMEI / Polo Educac UAB (S.José)', endereco:''},
  {id:28, categoria:'Educação', nome:'EMEI do Paraíso', endereco:''},
  {id:29, categoria:'Educação', nome:'EMEI Nova Cidade', endereco:''},
  {id:30, categoria:'Educação', nome:'EMEI Parque Aliança', endereco:''},
  {id:31, categoria:'Educação', nome:'EMEI São Lourenço do Turvo', endereco:''},
  {id:32, categoria:'Educação', nome:'EMEI Verônica Dropello (Centro)', endereco:''},
  {id:33, categoria:'Educação', nome:'EMEI/Creche da Vila Pereira', endereco:''},
  {id:34, categoria:'Educação', nome:'EMEI/Creche do Laranjeiras', endereco:''},
  {id:35, categoria:'Educação', nome:'EMEI/Creche São Bom Jesus', endereco:''},
  {id:36, categoria:'Educação', nome:'Escola CAIC', endereco:''},
  {id:37, categoria:'Saúde', nome:'ESF de Silvânia', endereco:''},
  {id:38, categoria:'Outros', nome:'Estação Ferroviária', endereco:''},
  {id:39, categoria:'Esporte', nome:'Estadio Futebol Silvânia', endereco:''},
  {id:40, categoria:'Esporte', nome:'Estádio Futebol Vila Maria', endereco:''},
  {id:41, categoria:'Saúde', nome:'Farmácia Municipal', endereco:''},
  {id:42, categoria:'Outros', nome:'Feira do Jd. do Bosque/B. Alto', endereco:''},
  {id:43, categoria:'Praças e Lazer', nome:'G. Esporte e P. Infantil Paraíso', endereco:''},
  {id:44, categoria:'Esporte', nome:'Ginásio de Esportes GIJA', endereco:''},
  {id:45, categoria:'Esporte', nome:'Ginásio Esp. São Bom Jesus', endereco:''},
  {id:46, categoria:'Outros', nome:'Incubadora de Empresas', endereco:''},
  {id:47, categoria:'Praças e Lazer', nome:'P. Cidadão V. Maria e Campo', endereco:''},
  {id:48, categoria:'Educação', nome:'P. Infantil Laranjeiras/EMEI/ESF', endereco:''},
  {id:49, categoria:'Praças e Lazer', nome:'P. Infantil Paraíso e Entorno', endereco:''},
  {id:50, categoria:'Praças e Lazer', nome:'Parque Infantil Laranjeiras', endereco:''},
  {id:51, categoria:'Praças e Lazer', nome:'Pequeno Cidadão do Paraíso', endereco:''},
  {id:52, categoria:'Praças e Lazer', nome:'Pequeno Cidadão V. Pereira', endereco:''},
  {id:53, categoria:'Praças e Lazer', nome:'Pequeno Cidadão Vila Maria', endereco:''},
  {id:54, categoria:'Outros', nome:'PEV do Paraíso', endereco:''},
  {id:55, categoria:'Praças e Lazer', nome:'Pista de Skate do Jd. Brasil', endereco:''},
  {id:56, categoria:'Saúde', nome:'Posto Saúde Central', endereco:''},
  {id:57, categoria:'Praças e Lazer', nome:'Praça Central (01)', endereco:''},
  {id:58, categoria:'Praças e Lazer', nome:'Praça Central (02)', endereco:''},
  {id:59, categoria:'Praças e Lazer', nome:'Praça da Abolição', endereco:''},
  {id:60, categoria:'Praças e Lazer', nome:'Praça da Vila Pereira', endereco:''},
  {id:61, categoria:'Praças e Lazer', nome:'Praça do IV Centenário', endereco:''},
  {id:62, categoria:'Praças e Lazer', nome:'Praça do Jd. Paraíso', endereco:''},
  {id:63, categoria:'Praças e Lazer', nome:'Praça do São José', endereco:''},
  {id:64, categoria:'Praças e Lazer', nome:'Praça e Pista Skate Jd. Brasil', endereco:''},
  {id:65, categoria:'Praças e Lazer', nome:'Praça Jd. Santa Rosa', endereco:''},
  {id:66, categoria:'Praças e Lazer', nome:'Praça Las Palmas', endereco:''},
  {id:67, categoria:'Praças e Lazer', nome:'Praça Nova Cidade', endereco:''},
  {id:68, categoria:'Praças e Lazer', nome:'Praça Santa Cruz', endereco:''},
  {id:69, categoria:'Praças e Lazer', nome:'Praça São Lourenço do Turvo', endereco:''},
  {id:70, categoria:'Praças e Lazer', nome:'Praça Vila Pereira', endereco:''},
  {id:71, categoria:'Praças e Lazer', nome:'Praça Vila Santa Cruz', endereco:''},
  {id:72, categoria:'Assistência Social', nome:'Projeto Pão Nosso - Bom Retiro', endereco:''},
  {id:73, categoria:'Esporte', nome:'Quadra e Campo Fut. Retiro', endereco:''},
  {id:74, categoria:'Assistência Social', nome:'Sec. de Des. Social', endereco:''},
  {id:75, categoria:'Outros', nome:'Terminal Rodoviário', endereco:''},
  {id:76, categoria:'Outros', nome:'Terminal Rodoviário (01)', endereco:''},
  {id:77, categoria:'Outros', nome:'Terminal Rodoviário (02)', endereco:''},
  {id:78, categoria:'Saúde', nome:'UBS da Vila Pereira', endereco:''},
  {id:79, categoria:'Saúde', nome:'UBS de São Lourenço do Turvo', endereco:''},
  {id:80, categoria:'Saúde', nome:'USB do Paraíso', endereco:''},
  {id:81, categoria:'Saúde', nome:'USB do São José', endereco:''},
  {id:82, categoria:'Saúde', nome:'USF do Laranjeiras', endereco:''},
  {id:83, categoria:'Saúde', nome:'USF do Paraíso', endereco:''},
  {id:84, categoria:'Saúde', nome:'USF do São Bom Jesus', endereco:''},
  {id:85, categoria:'Saúde', nome:'USF Las Lomas', endereco:''},
  {id:86, categoria:'Saúde', nome:'USF Nova Cidade', endereco:''},
  {id:87, categoria:'Saúde', nome:'USF Parque Aliança', endereco:''},
  {id:88, categoria:'Saúde', nome:'Vigilância Sanitária', endereco:''},

  /* Ficha Ronda Semanal da Cidade — Região Oeste (Turno Diurno). Ordem e serviço exatamente
     como no talão de papel usado em campo. Para cadastrar outras regiões (Sul, Norte, Centro,
     Leste...) no mesmo padrão, copie este bloco, troque a categoria e ajuste local/serviço. */
  {id:200, categoria:'Região Oeste', nome:'Praça Central (01)', endereco:'Serviço: Parada 15 min'},
  {id:201, categoria:'Região Oeste', nome:'Farmácia Municipal', endereco:'Serviço: Entrar'},
  {id:202, categoria:'Região Oeste', nome:'Posto Saúde Central', endereco:'Serviço: Entrar'},
  {id:203, categoria:'Região Oeste', nome:'Praça da Abolição', endereco:'Serviço: Ronda'},
  {id:204, categoria:'Região Oeste', nome:'EMEI/Creche da Vila Pereira', endereco:'Serviço: Entrar'},
  {id:205, categoria:'Região Oeste', nome:'UBS da Vila Pereira', endereco:'Serviço: Entrar'},
  {id:206, categoria:'Região Oeste', nome:'Praça da Vila Pereira', endereco:'Serviço: Ronda'},
  {id:207, categoria:'Região Oeste', nome:'Campo Futebol V. Pereira', endereco:'Serviço: Ronda'},
  {id:208, categoria:'Região Oeste', nome:'Praça Jd. Santa Rosa', endereco:'Serviço: Ronda'},
  {id:209, categoria:'Região Oeste', nome:'EMEI/Creche São Bom Jesus', endereco:'Serviço: Entrar'},
  {id:210, categoria:'Região Oeste', nome:'USF do São Bom Jesus', endereco:'Serviço: Entrar'},
  {id:211, categoria:'Região Oeste', nome:'Ginásio Esp. São Bom Jesus', endereco:'Serviço: Ronda'},
  {id:212, categoria:'Região Oeste', nome:'EMEI/Creche do Laranjeiras', endereco:'Serviço: Entrar'},
  {id:213, categoria:'Região Oeste', nome:'Parque Infantil Laranjeiras', endereco:'Serviço: Ronda'},
  {id:214, categoria:'Região Oeste', nome:'USF do Laranjeiras', endereco:'Serviço: Entrar'},
  {id:215, categoria:'Região Oeste', nome:'Cemitério Municipal', endereco:'Serviço: Ronda interna'},
  {id:216, categoria:'Região Oeste', nome:'Pequeno Cidadão V. Pereira', endereco:'Serviço: Entrar'},
  {id:217, categoria:'Região Oeste', nome:'C.E.C. (Centro)', endereco:'Serviço: Parada 15 min'},
  {id:218, categoria:'Região Oeste', nome:'Vigilância Sanitária', endereco:'Serviço: Entrar'},
  {id:219, categoria:'Região Oeste', nome:'Sec. de Des. Social', endereco:'Serviço: Entrar'},
  {id:220, categoria:'Região Oeste', nome:'Praça Central (02)', endereco:'Serviço: Parada 15 min'},
  {id:221, categoria:'Região Oeste', nome:'Terminal Rodoviário', endereco:'Serviço: Parada 15 min'},
  {id:222, categoria:'Região Oeste', nome:'Praça Vila Santa Cruz', endereco:'Serviço: Parada 15 min'},
  {id:223, categoria:'Região Oeste', nome:'Conjunto Poliesportivo', endereco:'Serviço: Parada 15 min'},
  {id:224, categoria:'Região Oeste', nome:'E.M. Adelino Bordignon', endereco:'Serviço: Entrar'},
  {id:225, categoria:'Região Oeste', nome:'ESF de Silvânia', endereco:'Serviço: Entrar'},
  {id:226, categoria:'Região Oeste', nome:'Estádio Futebol Silvânia', endereco:'Serviço: Rondar'},

  /* Ficha Ronda Semanal da Cidade — Região Sul (Turno Diurno). */
  {id:300, categoria:'Região Sul', nome:'Praça Central (01)', endereco:'Serviço: Parada 15 min'},
  {id:301, categoria:'Região Sul', nome:'Praça da Abolição', endereco:'Serviço: Parada 15 min'},
  {id:302, categoria:'Região Sul', nome:'Conjunto Poliesportivo', endereco:'Serviço: Parada 15 min'},
  {id:303, categoria:'Região Sul', nome:'USF Las Lomas', endereco:'Serviço: Entrar'},
  {id:304, categoria:'Região Sul', nome:'USF Nova Cidade', endereco:'Serviço: Entrar'},
  {id:305, categoria:'Região Sul', nome:'EMEI Nova Cidade', endereco:'Serviço: Entrar'},
  {id:306, categoria:'Região Sul', nome:'EMEF Nova Cidade', endereco:'Serviço: Entrar'},
  {id:307, categoria:'Região Sul', nome:'CREAS – Monte Carlo', endereco:'Serviço: Entrar'},
  {id:308, categoria:'Região Sul', nome:'Centro Convivência do Idoso', endereco:'Serviço: Entrar'},
  {id:309, categoria:'Região Sul', nome:'Praça Nova Cidade', endereco:'Serviço: Ronda'},
  {id:310, categoria:'Região Sul', nome:'EMEI do Paraíso', endereco:'Serviço: Entrar'},
  {id:311, categoria:'Região Sul', nome:'USF do Paraíso', endereco:'Serviço: Entrar'},
  {id:312, categoria:'Região Sul', nome:'USB do Paraíso', endereco:'Serviço: Entrar'},
  {id:313, categoria:'Região Sul', nome:'G. Esporte e P. Infantil Paraíso', endereco:'Serviço: Ronda'},
  {id:314, categoria:'Região Sul', nome:'Pequeno Cidadão do Paraíso', endereco:'Serviço: Entrar'},
  {id:315, categoria:'Região Sul', nome:'PEV do Paraíso', endereco:'Serviço: Ronda'},
  {id:316, categoria:'Região Sul', nome:'Campo Futebol do Toriba', endereco:'Serviço: Ronda'},
  {id:317, categoria:'Região Sul', nome:'Praça do Jd. Paraíso', endereco:'Serviço: Parada 15 min'},
  {id:318, categoria:'Região Sul', nome:'Casa Pipa', endereco:'Serviço: Ronda'},
  {id:319, categoria:'Região Sul', nome:'Creche Azulville/Imperador', endereco:'Serviço: Entrar'},
  {id:320, categoria:'Região Sul', nome:'Aeródromo (Aeroporto)', endereco:'Serviço: Ronda'},
  {id:321, categoria:'Região Sul', nome:'EMEF Fazenda Tamanduá', endereco:'Serviço: Entrar'},
  {id:322, categoria:'Região Sul', nome:'EMEI São Lourenço do Turvo', endereco:'Serviço: Entrar'},
  {id:323, categoria:'Região Sul', nome:'EMEF São Lourenço do Turvo', endereco:'Serviço: Entrar'},
  {id:324, categoria:'Região Sul', nome:'UBS de São Lourenço do Turvo', endereco:'Serviço: Entrar'},
  {id:325, categoria:'Região Sul', nome:'Campo Futebol S. L. do Turvo', endereco:'Serviço: Ronda'},
  {id:326, categoria:'Região Sul', nome:'Praça São Lourenço do Turvo', endereco:'Serviço: Entrar'},

  /* Ficha Ronda Semanal da Cidade — Geral Fim de Semana (Turno Diurno). */
  {id:400, categoria:'Geral Fim de Semana', nome:'Praça Central (01)', endereco:'Serviço: Parada 15 min'},
  {id:401, categoria:'Geral Fim de Semana', nome:'Praça da Abolição', endereco:'Serviço: Ronda'},
  {id:402, categoria:'Geral Fim de Semana', nome:'Conjunto Poliesportivo (Manhã)', endereco:'Serviço: Parada 15 min'},
  {id:403, categoria:'Geral Fim de Semana', nome:'Terminal Rodoviário', endereco:'Serviço: Entrar'},
  {id:404, categoria:'Geral Fim de Semana', nome:'Incubadora de Empresas', endereco:'Serviço: Ronda'},
  {id:405, categoria:'Geral Fim de Semana', nome:'Estação Ferroviária', endereco:'Serviço: Entrar'},
  {id:406, categoria:'Geral Fim de Semana', nome:'Compl. da Matinha do Bosque', endereco:'Serviço: Parada 15 min'},
  {id:407, categoria:'Geral Fim de Semana', nome:'Feira do Jd. do Bosque/B. Alto', endereco:'Serviço: Ronda'},
  {id:408, categoria:'Geral Fim de Semana', nome:'Complexo do CEU', endereco:'Serviço: Ronda'},
  {id:409, categoria:'Geral Fim de Semana', nome:'Escola CAIC', endereco:'Serviço: Entrar'},
  {id:410, categoria:'Geral Fim de Semana', nome:'CAJU Piscina', endereco:'Serviço: Entrar'},
  {id:411, categoria:'Geral Fim de Semana', nome:'Praça e Pista Skate Jd. Brasil', endereco:'Serviço: Ronda'},
  {id:412, categoria:'Geral Fim de Semana', nome:'P. Cidadão V. Maria e Campo', endereco:'Serviço: Entrar'},
  {id:413, categoria:'Geral Fim de Semana', nome:'Praça Jd. Santa Rosa', endereco:'Serviço: Parada 15 min'},
  {id:414, categoria:'Geral Fim de Semana', nome:'P. Infantil Laranjeiras/EMEI/ESF', endereco:'Serviço: Ronda'},
  {id:415, categoria:'Geral Fim de Semana', nome:'Praça Vila Pereira', endereco:'Serviço: Parada 15 min'},
  {id:416, categoria:'Geral Fim de Semana', nome:'CEC - Centro', endereco:'Serviço: Entrar'},
  {id:417, categoria:'Geral Fim de Semana', nome:'P. Infantil Paraíso e Entorno', endereco:'Serviço: Ronda'},
  {id:418, categoria:'Geral Fim de Semana', nome:'Praça Las Palmas', endereco:'Serviço: Ronda'},
  {id:419, categoria:'Geral Fim de Semana', nome:'Praça Santa Cruz', endereco:'Serviço: Parada 15 min'},
  {id:420, categoria:'Geral Fim de Semana', nome:'Terminal Rodoviário (02)', endereco:'Serviço: Parada 15 min'},
  {id:421, categoria:'Geral Fim de Semana', nome:'Praça Central (02)', endereco:'Serviço: Parada 15 min'},
  {id:422, categoria:'Geral Fim de Semana', nome:'Conjunto Poliesportivo e Pq. Ecológico', endereco:'Serviço: Permanecer no local das 16h às 18h — rua do esquenta, ao lado do banheiro, dar uma volta completa no lago e ao lado da Secretaria de Esportes'},

  /* Ficha de Patrulhamento Próprio Público — Geral, Turno Noturno. */
  {id:500, categoria:'Geral Noturno', nome:'Praça Central (01)', endereco:'Serviço: Parada 15 min'},
  {id:501, categoria:'Geral Noturno', nome:'Praça da Abolição', endereco:'Serviço: Parada 15 min'},
  {id:502, categoria:'Geral Noturno', nome:'Conjunto Poliesportivo (01)', endereco:'Serviço: Parada 15 min'},
  {id:503, categoria:'Geral Noturno', nome:'Prefeitura Municipal', endereco:'Serviço: Entrar'},
  {id:504, categoria:'Geral Noturno', nome:'Terminal Rodoviário', endereco:'Serviço: Parada 15 min'},
  {id:505, categoria:'Geral Noturno', nome:'Incubadora de Empresas', endereco:'Serviço: Rondar'},
  {id:506, categoria:'Geral Noturno', nome:'Estação Ferroviária', endereco:'Serviço: Entrar'},
  {id:507, categoria:'Geral Noturno', nome:'Matinha do Bosque', endereco:'Serviço: Parada 15 min'},
  {id:508, categoria:'Geral Noturno', nome:'Conj. Esport. do Bosque', endereco:'Serviço: Ronda'},
  {id:509, categoria:'Geral Noturno', nome:'Campo Futebol Jd. Popular', endereco:'Serviço: Ronda'},
  {id:510, categoria:'Geral Noturno', nome:'Complexo do CEU', endereco:'Serviço: Ronda'},
  {id:511, categoria:'Geral Noturno', nome:'Praça do Jd. Popular', endereco:'Serviço: Ronda'},
  {id:512, categoria:'Geral Noturno', nome:'Escola CAIC', endereco:'Serviço: Entrar'},
  {id:513, categoria:'Geral Noturno', nome:'CAJU Piscina', endereco:'Serviço: Entrar'},
  {id:514, categoria:'Geral Noturno', nome:'Praça e Pista Skate Jd. Brasil', endereco:'Serviço: Ronda'},
  {id:515, categoria:'Geral Noturno', nome:'Peq. Cidadão V. Maria e Campo', endereco:'Serviço: Entrar'},
  {id:516, categoria:'Geral Noturno', nome:'Praça Jd. Santa Rosa', endereco:'Serviço: Ronda'},
  {id:517, categoria:'Geral Noturno', nome:'P. Inf. Laranjeiras / EMEI / ESF', endereco:'Serviço: Ronda'},
  {id:518, categoria:'Geral Noturno', nome:'Praça Vila Pereira', endereco:'Serviço: Ronda'},
  {id:519, categoria:'Geral Noturno', nome:'CEC - Centro', endereco:'Serviço: Entrar'},
  {id:520, categoria:'Geral Noturno', nome:'Terminal Rodoviário (02)', endereco:'Serviço: Parada 15 min'},
  {id:521, categoria:'Geral Noturno', nome:'Praça Central (02)', endereco:'Serviço: Parada 15 min'},
  {id:522, categoria:'Geral Noturno', nome:'P. Infantil Paraíso e Entorno', endereco:'Serviço: Ronda'},
  {id:523, categoria:'Geral Noturno', nome:'Praça Las Palmas', endereco:'Serviço: Ronda'},
  {id:524, categoria:'Geral Noturno', nome:'Praça Santa Cruz', endereco:'Serviço: Parada 15 min'},
  {id:525, categoria:'Geral Noturno', nome:'Parque Ecológico (Lago)', endereco:'Serviço: Parada 30 min'},
  {id:526, categoria:'Geral Noturno', nome:'Conjunto Poliesportivo (02)', endereco:'Serviço: Parada 15 min'},

  /* Ficha Ronda Semanal da Cidade — Região Noroeste (Turno Diurno). */
  {id:700, categoria:'Região Noroeste', nome:'Praça Central (01)', endereco:'Serviço: Parada 15 min'},
  {id:701, categoria:'Região Noroeste', nome:'Terminal Rodoviário (01)', endereco:'Serviço: Parada 15 min'},
  {id:702, categoria:'Região Noroeste', nome:'EMEI Parque Aliança', endereco:'Serviço: Entrar'},
  {id:703, categoria:'Região Noroeste', nome:'Creche Parque Aliança', endereco:'Serviço: Entrar'},
  {id:704, categoria:'Região Noroeste', nome:'Ginásio de Esportes GIJA', endereco:'Serviço: Ronda'},
  {id:705, categoria:'Região Noroeste', nome:'Campo Fut. (Proj. Bom de Bola)', endereco:'Serviço: Ronda'},
  {id:706, categoria:'Região Noroeste', nome:'USF Parque Aliança', endereco:'Serviço: Entrar'},
  {id:707, categoria:'Região Noroeste', nome:'USB do São José', endereco:'Serviço: Entrar'},
  {id:708, categoria:'Região Noroeste', nome:'EMEI / Polo Educac UAB (S.José)', endereco:'Serviço: Entrar'},
  {id:709, categoria:'Região Noroeste', nome:'Praça do São José', endereco:'Serviço: Parada 15 min'},
  {id:710, categoria:'Região Noroeste', nome:'Pista de Skate do Jd. Brasil', endereco:'Serviço: Ronda'},
  {id:711, categoria:'Região Noroeste', nome:'Canil', endereco:'Serviço: Ronda'},
  {id:712, categoria:'Região Noroeste', nome:'Pequeno Cidadão Vila Maria', endereco:'Serviço: Entrar'},
  {id:713, categoria:'Região Noroeste', nome:'Estádio Futebol Vila Maria', endereco:'Serviço: Ronda'},
  {id:714, categoria:'Região Noroeste', nome:'C.E.C. (Centro)', endereco:'Serviço: Entrar'},
  {id:715, categoria:'Região Noroeste', nome:'EMEI Verônica Dropello (Centro)', endereco:'Serviço: Entrar'},
  {id:716, categoria:'Região Noroeste', nome:'Casa da Agricultura', endereco:'Serviço: Entrar'},
  {id:717, categoria:'Região Noroeste', nome:'Praça da Abolição', endereco:'Serviço: Parada 15 min'},
  {id:718, categoria:'Região Noroeste', nome:'Conjunto Poliesportivo', endereco:'Serviço: Parada 15 min'},
  {id:719, categoria:'Região Noroeste', nome:'Praça Central (02)', endereco:'Serviço: Parada 15 min'},
  {id:720, categoria:'Região Noroeste', nome:'Terminal Rodoviário (02)', endereco:'Serviço: Parada 15 min'},
  {id:721, categoria:'Região Noroeste', nome:'Estação Ferroviária', endereco:'Serviço: Entrar'},
  {id:722, categoria:'Região Noroeste', nome:'Praça do IV Centenário', endereco:'Serviço: Ronda'},
  {id:723, categoria:'Região Noroeste', nome:'CRAS do IV Centenário', endereco:'Serviço: Entrar'},
  {id:527, categoria:'Região Noroeste', nome:'Quadra e Campo Fut. Retiro', endereco:'Serviço: Entrar'},
  {id:528, categoria:'Região Noroeste', nome:'Projeto Pão Nosso - Bom Retiro', endereco:'Serviço: Entrar'},
  {id:529, categoria:'Região Noroeste', nome:'Incubadora de Empresas', endereco:'Serviço: Entrar'},

  /* Ficha Ronda Semanal da Cidade — Região Sudoeste (Turno Diurno). */
  {id:600, categoria:'Região Sudoeste', nome:'Praça Central (01)', endereco:'Serviço: Parada 15 min'},
  {id:601, categoria:'Região Sudoeste', nome:'Farmácia Central', endereco:'Serviço: Entrar'},
  {id:602, categoria:'Região Sudoeste', nome:'Terminal Rodoviário', endereco:'Serviço: Parada 15 min'},
  {id:603, categoria:'Região Sudoeste', nome:'Estação Ferroviária', endereco:'Serviço: Ronda'},
  {id:604, categoria:'Região Sudoeste', nome:'Incubadora de Empresas', endereco:'Serviço: Ronda'},
  {id:605, categoria:'Região Sudoeste', nome:'ESF do Jd. Cadioli', endereco:'Serviço: Entrar'},
  {id:606, categoria:'Região Sudoeste', nome:'EMEI - Creche do Balista', endereco:'Serviço: Entrar'},
  {id:607, categoria:'Região Sudoeste', nome:'Quadra e Campo Fut. do Retiro', endereco:'Serviço: Ronda'},
  {id:608, categoria:'Região Sudoeste', nome:'Praça do IV Centenário', endereco:'Serviço: Ronda'},
  {id:609, categoria:'Região Sudoeste', nome:'CRAS do IV Centenário', endereco:'Serviço: Entrar'},
  {id:610, categoria:'Região Sudoeste', nome:'EMEI do IV Centenário/Sta. Cruz', endereco:'Serviço: Entrar'},
  {id:611, categoria:'Região Sudoeste', nome:'Creche do IV Centenário', endereco:'Serviço: Entrar'},
  {id:612, categoria:'Região Sudoeste', nome:'Praça Santa Cruz', endereco:'Serviço: Parada 15 min'},
  {id:613, categoria:'Região Sudoeste', nome:'EM Adelino Bordignon', endereco:'Serviço: Entrar'},
  {id:614, categoria:'Região Sudoeste', nome:'Conjunto Poliesportivo', endereco:'Serviço: Ronda'},
  {id:615, categoria:'Região Sudoeste', nome:'EMEI Jd. Cambuí', endereco:'Serviço: Entrar'},
  {id:616, categoria:'Região Sudoeste', nome:'Praça Jd. Cambuí', endereco:'Serviço: Ronda'},
  {id:617, categoria:'Região Sudoeste', nome:'ESF Las Lomas', endereco:'Serviço: Entrar'},
  {id:618, categoria:'Região Sudoeste', nome:'Creche da Acácias', endereco:'Serviço: Entrar'},
  {id:619, categoria:'Região Sudoeste', nome:'LUME Acácias', endereco:'Serviço: Entrar'},
  {id:620, categoria:'Região Sudoeste', nome:'Aeródromo (Aeroporto)', endereco:'Serviço: Ronda'},
  {id:621, categoria:'Região Sudoeste', nome:'Praça da Buscardi', endereco:'Serviço: Parada 15 min'},
  {id:622, categoria:'Região Sudoeste', nome:'Campo Futebol Flamenguinho', endereco:'Serviço: Ronda'},
  {id:623, categoria:'Região Sudoeste', nome:'UBS Centro (Postão)', endereco:'Serviço: Entrar'},
  {id:624, categoria:'Região Sudoeste', nome:'CAPS (Saúde Mental)', endereco:'Serviço: Entrar'},
  {id:625, categoria:'Região Sudoeste', nome:'Centrinho', endereco:'Serviço: Entrar'},
];

/* Anexos (fotos/arquivos) e Croqui (foto + marcação de avaria) por formulário */
let anexosState = {};   // formKey -> [{id,name,dataUrl}]
let anexoSeq = 0;
let croquiState = {};   // formKey -> [{id, bg:dataURL, marks:[{x,y}]}, ...]
let croquiSeq = 0;

const GRADUACOES = [
  "GCM de 3ª Classe",
  "GCM de 2ª Classe",
  "GCM de 1ª Classe",
  "GCM de Classe Especial",
  "GCM de Classe Distinta",
  "GCM Subinspetor",
  "GCM Inspetor",
  "Subcomandante da GCM",
  "Comandante da GCM"
];

const NATUREZAS = [
  "Apoio a órgão de segurança (PM/PC/Bombeiros/SAMU)",
  "Perturbação do sossego público",
  "Dano ao patrimônio público municipal",
  "Comércio ambulante irregular",
  "Ocupação irregular de via/logradouro público",
  "Apoio à fiscalização de trânsito",
  "Acidente de trânsito",
  "Pessoa em situação de rua",
  "Animal em via pública / maus-tratos",
  "Flagrante delito",
  "Localização de objeto/pessoa",
  "Atendimento em escola municipal",
  "Vandalismo / pichação",
  "Perturbação em evento / equipamento público",
  "Ronda escolar / patrulhamento preventivo",
  "Outros"
];

const NATUREZA_CODIGOS = {};
NATUREZAS.forEach((n,i)=>{ NATUREZA_CODIGOS[n] = String(i+1).padStart(2,'0'); });

const CATALOGO_CODIGOS = [
  { grupo: "A — Crimes contra a pessoa", itens: [
    { codigo: "A01", label: "Homicídio simples" },
    { codigo: "A02", label: "Homicídio qualificado" },
    { codigo: "A03", label: "Homicídio / tentativa" },
    { codigo: "A04", label: "Aborto" },
    { codigo: "A05", label: "Lesão corporal dolosa / agressão" },
    { codigo: "A06", label: "Infanticídio" },
    { codigo: "A07", label: "Periclitação da vida (especificar)" },
    { codigo: "A08", label: "Abandono de recém-nascido" },
    { codigo: "A09", label: "Omissão de socorro" },
    { codigo: "A10", label: "Ameaça" },
    { codigo: "A11", label: "Sequestro e/ou cárcere privado" },
    { codigo: "A12", label: "Violação de domicílio" },
    { codigo: "A13", label: "Maus tratos" },
    { codigo: "A14", label: "Racismo, preconceito e discriminação" },
    { codigo: "A15", label: "Aluno esquecido na escola" },
    { codigo: "A16", label: "Escolta de alunos" },
    { codigo: "A17", label: "Homicídio culposo" },
    { codigo: "A18", label: "Suicídio" },
    { codigo: "A19", label: "Tentativa de suicídio" },
    { codigo: "A20", label: "Indução, instigação ou auxílio ao suicídio" },
    { codigo: "A21", label: "Lesão corporal culposa" },
    { codigo: "A24", label: "Abandono de incapaz" },
    { codigo: "A25", label: "Rixa" },
    { codigo: "A26", label: "Calúnia" },
    { codigo: "A27", label: "Difamação" },
    { codigo: "A28", label: "Injúria" },
    { codigo: "A29", label: "Injúria real" },
    { codigo: "A30", label: "Constrangimento ilegal" },
    { codigo: "A31", label: "Redução a condição análoga à de escravo" },
    { codigo: "A99", label: "Outros atos contra pessoa (identificar)" },
  ]},
  { grupo: "B — Crimes contra o patrimônio", itens: [
    { codigo: "B01", label: "Furto próprio público" },
    { codigo: "B02", label: "Violação de domicílio" },
    { codigo: "B03", label: "Furto / tentativa próprio público" },
    { codigo: "B04", label: "Roubo" },
    { codigo: "B05", label: "Roubo / tentativa" },
    { codigo: "B06", label: "Extorsão" },
    { codigo: "B07", label: "Posse / invasão de propriedade" },
    { codigo: "B08", label: "Dano / depredação" },
    { codigo: "B09", label: "Apropriação indébita" },
    { codigo: "B10", label: "Estelionato / fraude" },
    { codigo: "B11", label: "Receptação" },
    { codigo: "B12", label: "Latrocínio" },
    { codigo: "B13", label: "Extorsão mediante sequestro" },
    { codigo: "B14", label: "Alarme disparado" },
    { codigo: "B15", label: "Alarme disparado acidentalmente" },
    { codigo: "B16", label: "Auto localizado" },
    { codigo: "B17", label: "Roubo com retenção da vítima" },
    { codigo: "B18", label: "Furto de particular" },
    { codigo: "B19", label: "Tentativa de furto de particular" },
    { codigo: "B20", label: "Estelionato / tentativa" },
    { codigo: "B25", label: "Danos ao patrimônio público" },
    { codigo: "B26", label: "Invasão de bens públicos municipais" },
    { codigo: "B99", label: "Outros atos contra o patrimônio (especificar)" },
  ]},
  { grupo: "C — Crimes contra a paz pública", itens: [
    { codigo: "C01", label: "Perturbação do sossego público" },
    { codigo: "C02", label: "Conduta inconveniente" },
    { codigo: "C03", label: "Embriaguez" },
    { codigo: "C04", label: "Desinteligência" },
    { codigo: "C05", label: "Vias de fato" },
    { codigo: "C06", label: "Rixa" },
    { codigo: "C07", label: "Trote" },
    { codigo: "C08", label: "Exercício ilegal da profissão ou atividade" },
    { codigo: "C09", label: "Incitação / apologia ao crime" },
    { codigo: "C10", label: "Associação criminosa" },
    { codigo: "C11", label: "Circulação / apreensão de moeda falsa" },
    { codigo: "C12", label: "Falsificação de documento" },
    { codigo: "C13", label: "Falsidade ideológica" },
    { codigo: "C14", label: "Crimes contra a saúde pública" },
    { codigo: "C99", label: "Outros atos contra a paz, fé e saúde pública (especificar)" },
  ]},
  { grupo: "D — Crimes contra os costumes", itens: [
    { codigo: "D01", label: "Estupro" },
    { codigo: "D02", label: "Ato obsceno" },
    { codigo: "D03", label: "Escrita ou objeto obsceno" },
    { codigo: "D04", label: "Importunação sexual" },
    { codigo: "D05", label: "Corrupção de menores" },
    { codigo: "D06", label: "Satisfação de lascívia mediante presença de criança ou adolescente" },
    { codigo: "D07", label: "Jogo de azar" },
    { codigo: "D08", label: "Vadiagem" },
    { codigo: "D09", label: "Mendicância" },
    { codigo: "D10", label: "Servir bebida alcoólica a menor/incapaz" },
    { codigo: "D11", label: "Desordem / perturbação da tranquilidade" },
    { codigo: "D12", label: "Estupro de vulnerável" },
    { codigo: "D13", label: "Violação sexual mediante fraude" },
    { codigo: "D14", label: "Assédio sexual" },
    { codigo: "D15", label: "Rufianismo" },
    { codigo: "D16", label: "Divulgação de cena de estupro / sexo / pornografia" },
    { codigo: "D17", label: "Tráfico de pessoa para exploração sexual" },
    { codigo: "D18", label: "Favorecimento à prostituição ou outra forma de exploração sexual" },
    { codigo: "D99", label: "Outros atos contra os costumes / dignidade sexual (especificar)" },
  ]},
  { grupo: "E — Crimes contra a adm. pública / cometidos por particular", itens: [
    { codigo: "E01", label: "Concussão" },
    { codigo: "E02", label: "Corrupção passiva" },
    { codigo: "E03", label: "Resistência" },
    { codigo: "E04", label: "Desobediência" },
    { codigo: "E05", label: "Desacato" },
    { codigo: "E06", label: "Peculato" },
    { codigo: "E07", label: "Contrabando / descaminho" },
    { codigo: "E08", label: "Abuso de autoridade" },
    { codigo: "E09", label: "Corrupção ativa" },
    { codigo: "E10", label: "Prevaricação" },
    { codigo: "E11", label: "Usurpação de função pública" },
    { codigo: "E12", label: "Exercício arbitrário ou abuso de poder" },
    { codigo: "E99", label: "Outros atos contra a administração pública" },
  ]},
  { grupo: "F — Crimes com entorpecente", itens: [
    { codigo: "F01", label: "Tráfico de entorpecente" },
    { codigo: "F02", label: "Uso, posse ou porte de entorpecente" },
    { codigo: "F03", label: "Encontro de entorpecente" },
    { codigo: "F04", label: "Drogado" },
    { codigo: "F05", label: "Objetos, utensílios, maquinários usados na fabricação de subst. entorpecente" },
    { codigo: "F06", label: "Associação para o tráfico" },
    { codigo: "F07", label: "Apreensão de entorpecente" },
    { codigo: "F99", label: "Outros atos relacionados a entorpecentes" },
  ]},
  { grupo: "G — Ocorrências com presos", itens: [
    { codigo: "G01", label: "Fuga de preso" },
    { codigo: "G02", label: "Motim / desordem" },
    { codigo: "G03", label: "Escolta de preso" },
    { codigo: "G04", label: "Revista em xadrez" },
    { codigo: "G05", label: "Tentativa de fuga" },
    { codigo: "G06", label: "Recaptura de preso / procurado da justiça" },
    { codigo: "G99", label: "Outros atos relacionados a presos" },
  ]},
  { grupo: "H — Oc. de manifestação pública", itens: [
    { codigo: "H01", label: "Greve" },
    { codigo: "H02", label: "Piquete" },
    { codigo: "H03", label: "Tumulto" },
    { codigo: "H04", label: "Passeata" },
    { codigo: "H05", label: "Saque" },
    { codigo: "H06", label: "Manifestação pública" },
    { codigo: "H99", label: "Outros atos em manifestações" },
  ]},
  { grupo: "I — Crimes contra o meio ambiente", itens: [
    { codigo: "I01", label: "Infração ambiental" },
    { codigo: "I02", label: "Infração ambiental de pesca" },
    { codigo: "I03", label: "Crime ambiental de pesca" },
    { codigo: "I04", label: "Poluição ambiental (visual ou sonora)" },
    { codigo: "I05", label: "Incêndio em mata nativa / pastagem" },
    { codigo: "I06", label: "Queima de lixo / indivíduo jogando lixo ou entulho" },
    { codigo: "I07", label: "Pichação" },
    { codigo: "I08", label: "Detenção de caçador / apreensão de armadilhas e apetrechos" },
    { codigo: "I09", label: "Encontro de animais mortos / retenção ou soltura de silvestres" },
    { codigo: "I10", label: "Encontro de lixo tóxico / hospitalar / industrial" },
    { codigo: "I11", label: "Pesca em época proibida (defeso) ou local interdito" },
    { codigo: "I12", label: "Uso de apetrechos de pesca proibidos" },
    { codigo: "I13", label: "Intervenção em área de preservação permanente (APP)" },
    { codigo: "I14", label: "Manter animal silvestre em cativeiro sem autorização" },
    { codigo: "I99", label: "Outros atos contra o meio ambiente" },
  ]},
  { grupo: "O — Outros oc. de ilícitos penais e legislação especial", itens: [
    { codigo: "O01", label: "Exercício ilegal de profissão / atividade" },
    { codigo: "O02", label: "Violação de sepultura" },
    { codigo: "O03", label: "Crueldade contra animais" },
    { codigo: "O04", label: "Envenenamento de água potável" },
    { codigo: "O05", label: "Crimes contra o consumidor" },
    { codigo: "O06", label: "Tortura" },
    { codigo: "O07", label: "Omissão na cautela de arma de fogo" },
    { codigo: "O08", label: "Crime contra economia popular" },
    { codigo: "O09", label: "Falsa identidade" },
    { codigo: "O10", label: "Porte ilegal de arma" },
    { codigo: "O11", label: "Disparo de arma de fogo" },
    { codigo: "O12", label: "Criança infratora" },
    { codigo: "O13", label: "Adolescente infrator" },
    { codigo: "O14", label: "Falsificação" },
    { codigo: "O15", label: "Falsidade ideológica" },
    { codigo: "O16", label: "Ameaça de bomba" },
    { codigo: "O17", label: "Explosão de bomba" },
    { codigo: "O18", label: "Soltura de balões / fogos" },
    { codigo: "O19", label: "Abandono material" },
    { codigo: "O20", label: "Entrega de filho menor a pessoa inidônea" },
    { codigo: "O21", label: "Abandono intelectual" },
    { codigo: "O22", label: "Subtração de incapaz" },
    { codigo: "O23", label: "Crime de desobediência a ordem judicial" },
    { codigo: "O24", label: "Crimes contra a ordem econômica" },
    { codigo: "O25", label: "Crime eleitoral" },
    { codigo: "O26", label: "Crimes contra o idoso" },
    { codigo: "O27", label: "Destruição, subtração ou ocultação de cadáver" },
    { codigo: "O28", label: "Vilipêndio de cadáver" },
    { codigo: "O29", label: "Encontro de cadáver" },
    { codigo: "O30", label: "Pornografia infantil" },
    { codigo: "O31", label: "Exploração sexual de criança ou adolescente" },
    { codigo: "O32", label: "Maus-tratos à criança / adolescente" },
    { codigo: "O33", label: "Corrupção de menores" },
    { codigo: "O34", label: "Incitação / provocação de tumulto" },
    { codigo: "O35", label: "Uso ilegítimo de uniforme ou distintivo" },
    { codigo: "O36", label: "Porte de arma branca" },
    { codigo: "O37", label: "Omissão na guarda / cautela de animais" },
    { codigo: "O38", label: "Outros atos contra o respeito aos mortos" },
    { codigo: "O39", label: "Outros atos envolvendo criança / adolescente" },
    { codigo: "O40", label: "Outros atos de legislação especial" },
    { codigo: "O99", label: "Outras ocorrências de ilícito penal" },
  ]},
  { grupo: "P — Ocorrências de trânsito", itens: [
    { codigo: "P01", label: "Auto abandonado" },
    { codigo: "P02", label: "Acidente de trânsito com vítima" },
    { codigo: "P03", label: "Acidente de trânsito sem vítima" },
    { codigo: "P04", label: "Atropelamento" },
    { codigo: "P05", label: "Acidente de trânsito com vítima e com carga perigosa" },
    { codigo: "P06", label: "Acidente de trânsito sem vítima com carga perigosa" },
    { codigo: "P07", label: "Acidente de trânsito com vítima presa em ferragem" },
    { codigo: "P08", label: "Direção de veículo sem habilitação" },
    { codigo: "P09", label: "Direção perigosa de veículo" },
    { codigo: "P10", label: "Auto lesão" },
    { codigo: "P11", label: "Apreensão de veículo" },
    { codigo: "P12", label: "Auto localizado" },
    { codigo: "P13", label: "Interdição / bloqueio de via pública" },
    { codigo: "P14", label: "Acidente de trânsito envolvendo veículo oficial ou (VTR)" },
    { codigo: "P15", label: "Homicídio culposo na direção de veículo automotor" },
    { codigo: "P16", label: "Lesão corporal culposa na direção de veículo automotor" },
    { codigo: "P17", label: "Omissão de socorro praticado por condutor de veículo" },
    { codigo: "P18", label: "Abandono de local de acidente praticado por condutor" },
    { codigo: "P19", label: "Travessia escolar" },
    { codigo: "P99", label: "Outras ocorrências de trânsito" },
  ]},
  { grupo: "R — Outras oc. de auxílio ao público", itens: [
    { codigo: "R01", label: "Acidente pessoal / trabalho" },
    { codigo: "R02", label: "Parturiente" },
    { codigo: "R03", label: "Demente / transporte de doentes mentais" },
    { codigo: "R04", label: "Morte natural" },
    { codigo: "R05", label: "Mal súbito" },
    { codigo: "R06", label: "Indigente" },
    { codigo: "R07", label: "Pessoa desprotegida" },
    { codigo: "R08", label: "Transporte de guardas municipais" },
    { codigo: "R09", label: "Transporte de migrantes" },
    { codigo: "R10", label: "Pessoa desaparecida" },
    { codigo: "R11", label: "Pessoa localizada" },
    { codigo: "R12", label: "Objeto abandonado / localizado" },
    { codigo: "R13", label: "Orientação" },
    { codigo: "R14", label: "Auxílio a gestante desamparada" },
    { codigo: "R15", label: "Auxílio a migrante" },
    { codigo: "R99", label: "Outras ocorrências de auxílio ao público" },
  ]},
  { grupo: "S — Ocorrências de bombeiros", itens: [
    { codigo: "S01", label: "Incêndio" },
    { codigo: "S02", label: "Vazamento de GLP com fogo" },
    { codigo: "S03", label: "Explosão ambiental" },
    { codigo: "S04", label: "Desastre / catástrofe" },
    { codigo: "S05", label: "Retirada de abelhas" },
    { codigo: "S06", label: "Superaquec. de equipamento" },
    { codigo: "S07", label: "Retirada de roedores" },
    { codigo: "S08", label: "Explosão" },
    { codigo: "S09", label: "Retirada de animais peçonhentos" },
    { codigo: "S10", label: "Vazamento de GLP" },
    { codigo: "S11", label: "Averiguação de incêndio sem resultado" },
    { codigo: "S12", label: "Acidente com prod. perigoso" },
    { codigo: "S13", label: "Afogamento" },
    { codigo: "S14", label: "Queda de árvore" },
    { codigo: "S15", label: "Queda de fio energizado" },
    { codigo: "S16", label: "Árvore com perigo de queda iminente" },
    { codigo: "S18", label: "Acidente com meio de transp." },
    { codigo: "S26", label: "Desmoronamento / escorregamento" },
    { codigo: "S28", label: "Desabamento" },
    { codigo: "S30", label: "Ameaça / desab. / desmor." },
    { codigo: "S32", label: "Objetos em local de risco" },
    { codigo: "S34", label: "Pessoa em local de risco" },
    { codigo: "S36", label: "Animal perigoso / raivoso / agressivo" },
    { codigo: "S38", label: "Animal em local de risco" },
    { codigo: "S42", label: "Cadáver desaparecido" },
    { codigo: "S44", label: "Objetos perdidos" },
    { codigo: "S46", label: "Enchente" },
    { codigo: "S48", label: "Vazamento de água" },
    { codigo: "S50", label: "Inundação" },
    { codigo: "S52", label: "Caso clínico" },
    { codigo: "S54", label: "Queda" },
    { codigo: "S60", label: "Insetos agressivos" },
    { codigo: "S62", label: "Embarc. em situação de risco" },
    { codigo: "S70", label: "Suspeita de situação de risco" },
    { codigo: "S71", label: "Incêndio em edificação / residência" },
    { codigo: "S72", label: "Explosão em local público ou privado" },
    { codigo: "S73", label: "Desabamento de estrutura" },
    { codigo: "S74", label: "Desmoronamento de terra / encosta" },
    { codigo: "S75", label: "Acidente com produtos químicos" },
    { codigo: "S99", label: "Outras ocorrências de bombeiro" },
  ]},
  { grupo: "T — Apoio a instituição pública", itens: [
    { codigo: "T01", label: "Apoio ao pol. ostensivo / outras VTR's" },
    { codigo: "T02", label: "Apoio a pol. especializado" },
    { codigo: "T03", label: "Apoio a outros órgãos pol. / outras GCM's" },
    { codigo: "T04", label: "Apoio a policial militar, civil e bombeiro" },
    { codigo: "T05", label: "Apoio ao ensino / instrução PM/GM" },
    { codigo: "T06", label: "Apoio a direção da escola" },
    { codigo: "T07", label: "Apoio ao poder judiciário" },
    { codigo: "T08", label: "Apoio a instituições públicas (depart. municipais)" },
    { codigo: "T09", label: "Apoio a instituições privadas" },
    { codigo: "T10", label: "Apoio a oficial de justiça" },
    { codigo: "T11", label: "Apoio ao conselho tutelar" },
    { codigo: "T12", label: "Projeto social" },
    { codigo: "T13", label: "SAMU e pronto socorro" },
    { codigo: "T14", label: "CAPS AD e CAPS saúde mental" },
    { codigo: "T15", label: "Apoio ao MP (Ministério Público)" },
    { codigo: "T99", label: "Apoio a outras inst. públicas" },
  ]},
  { grupo: "V — Outros atendimentos", itens: [
    { codigo: "V01", label: "Encontro de cadáver" },
    { codigo: "V02", label: "Averiguação de suspeito" },
    { codigo: "V06", label: "Preservação de local" },
    { codigo: "V07", label: "Ronda escolar" },
    { codigo: "V08", label: "Proteção pes. / patrimonial" },
    { codigo: "V09", label: "Transporte emergencial / transporte de doentes mentais" },
    { codigo: "V10", label: "Transporte" },
    { codigo: "V11", label: "Evacuação aero-médica" },
    { codigo: "V12", label: "Policiamento preventivo / patrulhamento em praças desportivas" },
    { codigo: "V13", label: "Instrução / treinamento" },
    { codigo: "V14", label: "Serviços internos" },
    { codigo: "V15", label: "Patrulhamento em festas / eventos religiosos" },
    { codigo: "V16", label: "Patrulhamento em feiras livres" },
    { codigo: "V17", label: "Patrulhamento em locais de lazer e diversão" },
    { codigo: "V18", label: "Deslocamentos para outros municípios" },
    { codigo: "V99", label: "Outros atendimentos" },
  ]},
  { grupo: "X — Violência doméstica", itens: [
    { codigo: "X01", label: "Ameaça" },
    { codigo: "X02", label: "Lesão corporal" },
    { codigo: "X03", label: "Psicológica" },
    { codigo: "X04", label: "Patrimonial" },
    { codigo: "X05", label: "Sexual" },
    { codigo: "X06", label: "Descumprimento protetiva" },
  ]},
];

function preencherCodigoNatureza(selectId, codigoId){
  const s = document.getElementById(selectId);
  const c = document.getElementById(codigoId);
  if(s && c){ c.value = NATUREZA_CODIGOS[s.value] || ''; }
}

function selCatalogoCodigos(id, value){
  return `<div class="field" style="grid-column:1/-1;">
    <label>Código de ocorrência (catálogo geral GCM)</label>
    <input type="text" id="${id}_busca" placeholder="Digite uma palavra-chave (ex: furto, incêndio, trânsito, animal...)" oninput="filtrarCatalogoCodigos('${id}')" autocomplete="off">
    <input type="hidden" id="${id}" value="${esc(value)}">
    <div class="catalogo-selecionado" id="${id}_selecionado">${value ? `<span>✓ Selecionado: <strong>${esc(value)}</strong></span><button type="button" class="remove-btn" onclick="limparCodigoCatalogo('${id}')">Remover</button>` : '<span style="color:var(--text-soft);">Nenhum código selecionado ainda.</span>'}</div>
    <div class="catalogo-resultados" id="${id}_resultados"></div>
  </div>`;
}

let catalogoMatchesAtual = [];

function filtrarCatalogoCodigos(id){
  const termo = (document.getElementById(id+'_busca')?.value || '').trim().toLowerCase();
  const container = document.getElementById(id+'_resultados');
  if(!container) return;
  if(termo.length < 2){ container.innerHTML = ''; return; }
  const matches = [];
  CATALOGO_CODIGOS.forEach(g=>{
    g.itens.forEach(it=>{
      const hay = (it.codigo+' '+it.label+' '+g.grupo).toLowerCase();
      if(hay.includes(termo)) matches.push({ codigo: it.codigo, label: it.label, grupo: g.grupo });
    });
  });
  catalogoMatchesAtual = matches;
  if(!matches.length){
    container.innerHTML = `<div style="padding:10px 12px;font-size:12.5px;color:var(--text-soft);">Nenhum código encontrado para "${esc(termo)}".</div>`;
    return;
  }
  container.innerHTML = matches.slice(0,30).map((it,i)=>`
    <div class="catalogo-item" onclick="selecionarCodigoCatalogoPorIndice('${id}', ${i})">
      <strong>${it.codigo}</strong> — ${esc(it.label)} <span class="catalogo-grupo">(${esc(it.grupo)})</span>
    </div>
  `).join('') + (matches.length>30 ? `<div style="padding:8px 12px;font-size:11.5px;color:var(--text-soft);">+${matches.length-30} outros resultados — refine a busca para ver mais opções.</div>` : '');
}

function selecionarCodigoCatalogoPorIndice(id, i){
  const it = catalogoMatchesAtual[i];
  if(!it) return;
  const full = it.codigo+' - '+it.label;
  const hidden = document.getElementById(id);
  if(hidden) hidden.value = full;
  const busca = document.getElementById(id+'_busca');
  if(busca) busca.value = '';
  const resultados = document.getElementById(id+'_resultados');
  if(resultados) resultados.innerHTML = '';
  const sel = document.getElementById(id+'_selecionado');
  if(sel) sel.innerHTML = `<span>✓ Selecionado: <strong>${esc(full)}</strong></span><button type="button" class="remove-btn" onclick="limparCodigoCatalogo('${id}')">Remover</button>`;
}

function limparCodigoCatalogo(id){
  const hidden = document.getElementById(id);
  if(hidden) hidden.value = '';
  const sel = document.getElementById(id+'_selecionado');
  if(sel) sel.innerHTML = '<span style="color:var(--text-soft);">Nenhum código selecionado ainda.</span>';
}

const ORIGENS = [
  "Central de Operações (CECOM/153)",
  "Via rádio — guarnição em rondas",
  "Presencial / diligência da guarnição",
  "Solicitação da Prefeitura Municipal",
  "Denúncia via aplicativo/telefone",
  "Encaminhamento de outro órgão"
];

const PROVIDENCIAS = [
  "Polícia Militar acionada",
  "Corpo de Bombeiros acionado",
  "SAMU acionado",
  "Conselho Tutelar acionado",
  "Encaminhado à Delegacia de Polícia",
  "Lavrado auto de infração administrativa",
  "Material apreendido",
  "Orientação/advertência verbal",
  "Vítima encaminhada a unidade de saúde",
  "Outro órgão municipal acionado"
];

/* ================= Firebase — sincronização em tempo real entre todos os aparelhos ================= */
const firebaseConfig = {
  apiKey: "AIzaSyCRzHdsQeX224oTtRA1j3nAMFuS_iqNI0w",
  authDomain: "gcm-matao.firebaseapp.com",
  databaseURL: "https://gcm-matao-default-rtdb.firebaseio.com",
  projectId: "gcm-matao",
  storageBucket: "gcm-matao.firebasestorage.app",
  messagingSenderId: "1089389819133",
  appId: "1:1089389819133:web:79eabcd51b2cf54b17ba94"
};
let firebaseUnavailable = false;
let db, auth;
try{
  firebase.initializeApp(firebaseConfig);

  /* App Check — DESATIVADO TEMPORARIAMENTE (ver nota abaixo).
     Camada extra que garante que as requisições ao Firebase vêm mesmo deste
     aplicativo (e não de um script/bot usando a configuração pública). Usa
     reCAPTCHA v3, que é invisível pra quem usa o app.
     MOTIVO DA DESATIVAÇÃO: a chave do reCAPTCHA só funciona nos domínios
     cadastrados para ela no Google. Se o domínio de publicação do app
     (ex.: dluizvieira123-cell.github.io) não estiver na lista de domínios
     autorizados dessa chave, a verificação falha e pode travar a
     inicialização do Firebase inteira — mesmo com o "enforcement" (bloqueio
     de fato) desligado no Firebase Console, e mesmo em redes diferentes,
     porque o problema é de configuração, não de conexão.
     Para reativar no futuro com segurança: (1) abrir o Firebase Console →
     App Check → reCAPTCHA v3 → conferir/cadastrar o domínio exato do app
     publicado; (2) só então descomentar o bloco abaixo. */
  // try{
  //   firebase.appCheck().activate(
  //     new firebase.appCheck.ReCaptchaV3Provider('6Lc7PIItAAAAAP-XR7IYI-uigrYy_-esNqKbC47-'),
  //     true // isTokenAutoRefreshEnabled — renova o token sozinho enquanto o app está aberto
  //   );
  // }catch(appCheckErr){
  //   console.error('App Check não pôde ser inicializado (app segue funcionando normalmente):', appCheckErr);
  // }

  db = firebase.database();
  auth = firebase.auth();
}catch(e){
  console.error('Falha ao inicializar o Firebase (provável falha ao carregar os scripts pela internet):', e);
  firebaseUnavailable = true;
  const stubRef = {
    on(){}, off(){}, once(){ return Promise.reject(new Error('firebase indisponível')); },
    child(){ return stubRef; }, set(){ return Promise.reject(new Error('firebase indisponível')); },
    remove(){ return Promise.reject(new Error('firebase indisponível')); }
  };
  db = { ref: () => stubRef };
  auth = {
    onAuthStateChanged(){}, signOut(){ return Promise.resolve(); },
    signInWithEmailAndPassword(){ return Promise.reject(new Error('firebase indisponível')); }
  };
}
/* Cada "unidade" (VTR Principal / VTR Auxiliar) grava numa raiz separada do banco,
   assim os registros das duas guarnições nunca se misturam. */
const REFS = {
  principal: {
    bo:    db.ref('occurrences'),
    ao:    db.ref('autos_ocorrencia'),
    rel:   db.ref('relatorios_diarios'),
    vist:  db.ref('vistorias_vtr'),
    ronda: db.ref('rondas_predeterminadas')
  },
  auxiliar: {
    bo:    db.ref('vtr_auxiliar/occurrences'),
    ao:    db.ref('vtr_auxiliar/autos_ocorrencia'),
    rel:   db.ref('vtr_auxiliar/relatorios_diarios'),
    vist:  db.ref('vtr_auxiliar/vistorias_vtr'),
    ronda: db.ref('vtr_auxiliar/rondas_predeterminadas')
  }
};
let firebaseReady = false;
let currentUser = null;
let syncStarted = false;
let offlineAuthMode = false; // true quando o login foi validado localmente (sem internet), aguardando revalidar com o Firebase quando a conexão voltar
/* Referência do listener de '.info/connected' atualmente ativo (se houver).
   Sem isso, cada novo login (sair e entrar de novo, sem recarregar a página)
   somava um listener de conexão novo em cima do(s) anterior(es), que nunca
   eram desligados no logout normal (com internet de volta). Isso deixava o
   indicador de conexão sujeito a ficar preso mostrando "Sem conexão" a partir
   do segundo login, com listeners duplicados da sessão anterior competindo
   com o da sessão atual. */
let connStatusRef = null;

function byCreatedDesc(a,b){ return new Date(b.criadoEm) - new Date(a.criadoEm); }

/* Evita que uma sincronização em segundo plano (o próprio salvamento "ecoando"
   de volta da nuvem, outro aparelho gravando um registro, reconexão etc.)
   redesenhe do zero o formulário que o usuário está preenchendo agora. Os
   campos do formulário (Data, natureza, endereço, histórico...) só existem no
   HTML até o momento de registrar — um render() no meio do preenchimento
   substitui esse HTML pelos valores antigos (formPrefill), apagando o que
   ainda não tinha sido digitado de novo, especialmente perto da hora de
   clicar em "Registrar". Fora das telas de formulário, a tela continua
   atualizando normalmente em tempo real. */
const FORM_VIEWS = new Set(['bo_form','ao_form','rel_form','vist_form','ronda_form']);
function safeRender(){
  if(FORM_VIEWS.has(currentView)) return;
  render();
}

/* ================= Fila local para quando faltar conexão ================= */
/* Guarda um overlay separado por unidade (principal/auxiliar) para que um registro
   pendente feito numa VTR nunca apareça ou seja sincronizado na outra. */
let pendingOverlayStore = {
  principal: { ao:{}, bo:{}, rel:{}, vist:{}, ronda:{} },
  auxiliar:  { ao:{}, bo:{}, rel:{}, vist:{}, ronda:{} }
};
let pendingOverlay = pendingOverlayStore[currentUnit]; // sempre aponta para o overlay da unidade ativa no momento

function getQueue(){
  try{ return JSON.parse(localStorage.getItem('gcm_pending_queue') || '[]'); }catch(e){ return []; }
}
function setQueue(q){
  try{ localStorage.setItem('gcm_pending_queue', JSON.stringify(q)); }catch(e){ /* ignora se localStorage indisponível */ }
}
function queueWrite(type, id, data){
  const q = getQueue().filter(item => !(item.type===type && String(item.id)===String(id) && (item.unit||'principal')===currentUnit));
  q.push({ type, id, data, ts: Date.now(), unit: currentUnit });
  setQueue(q);
}
function queueRemove(type, id){
  const q = getQueue().filter(item => !(item.type===type && String(item.id)===String(id) && (item.unit||'principal')===currentUnit));
  q.push({ type, id, remove:true, ts: Date.now(), unit: currentUnit });
  setQueue(q);
}
async function flushQueue(){
  const q = getQueue();
  if(!q.length) return;
  const remaining = [];
  let synced = 0;
  for(const item of q){
    try{
      const unit = item.unit || 'principal';
      const ref = REFS[unit][item.type].child(String(item.id));
      if(item.remove) await withOfflineTimeout(ref.remove());
      else await withOfflineTimeout(ref.set(item.data));
      delete pendingOverlayStore[unit][item.type][item.id];
      synced++;
    }catch(e){
      remaining.push(item);
    }
  }
  setQueue(remaining);
  if(synced > 0){
    showToast(synced===1 ? '1 registro pendente foi sincronizado com a nuvem.' : synced+' registros pendentes foram sincronizados com a nuvem.');
    safeRender();
  }
}

/* ================= Cache local dos dados (leitura offline) =================
   Guarda a última cópia de cada lista recebida do Firebase no aparelho.
   Assim, se o app for aberto sem internet, ele mostra o histórico já
   conhecido (não somente os registros pendentes de sincronizar). */
function dataCacheKey(unit, type){ return 'gcm_cache_'+unit+'_'+type; }
function saveDataCache(unit, type, list){
  try{ localStorage.setItem(dataCacheKey(unit,type), JSON.stringify(list)); }catch(e){ /* ignora se localStorage indisponível */ }
}
function loadDataCache(unit, type){
  try{ return JSON.parse(localStorage.getItem(dataCacheKey(unit,type)) || '[]'); }catch(e){ return []; }
}

/* ================= Login offline (sem internet) =================
   O Firebase Auth só consegue validar e-mail/senha com internet, pois a
   verificação acontece no servidor. Para permitir logar sem internet,
   guardamos no próprio aparelho — de forma criptografada, nunca em texto
   puro — a senha de cada login que já fez acesso online com sucesso
   neste aparelho. Assim, sem internet, o app confere a senha digitada
   contra essa cópia local. Quando a conexão voltar, o app revalida a
   sessão de verdade com o Firebase automaticamente, sem precisar digitar
   a senha de novo. */
async function getDeviceSalt(){
  let salt = localStorage.getItem('gcm_device_salt');
  if(!salt){
    const arr = crypto.getRandomValues(new Uint8Array(16));
    salt = Array.from(arr).map(b => b.toString(16).padStart(2,'0')).join('');
    localStorage.setItem('gcm_device_salt', salt);
  }
  return salt;
}
/* IMPORTANTE (segurança): a chave de criptografia é derivada do PIN local que a
   pessoa digita — nunca de um valor fixo no código. O PIN em si NUNCA é salvo em
   lugar nenhum; ele só existe na memória durante o uso e é descartado ao trocar de
   página/fechar o app. Sem o PIN certo, o AES-GCM não decifra a senha guardada
   (a verificação de autenticidade do próprio AES-GCM já rejeita a chave errada),
   então quem só tiver acesso ao armazenamento do aparelho não consegue recuperar a
   senha do Firebase salva ali. */
async function deriveCryptoKey(pin){
  if(!pin) throw new Error('PIN local é obrigatório para operações de login offline.');
  const salt = await getDeviceSalt();
  const enc = new TextEncoder();
  const keyMaterial = await crypto.subtle.importKey('raw', enc.encode(pin), {name:'PBKDF2'}, false, ['deriveKey']);
  return crypto.subtle.deriveKey(
    { name:'PBKDF2', salt: enc.encode(salt), iterations: 210000, hash:'SHA-256' },
    keyMaterial,
    { name:'AES-GCM', length:256 },
    false,
    ['encrypt','decrypt']
  );
}
function bufToB64(buf){ return btoa(String.fromCharCode(...new Uint8Array(buf))); }
function b64ToBuf(b64){ const bin = atob(b64); const arr = new Uint8Array(bin.length); for(let i=0;i<bin.length;i++) arr[i]=bin.charCodeAt(i); return arr.buffer; }
function getLocalCredentialStore(){
  try{ return JSON.parse(localStorage.getItem('gcm_saved_creds') || '{}'); }catch(e){ return {}; }
}
let offlinePinMemoria = null; // fica só em memória (RAM) durante a sessão; nunca é persistido em disco/localStorage

async function saveLocalCredential(email, pass, uid, pin){
  if(!pin){
    // Sem PIN definido pela pessoa, não guardamos a senha localmente — melhor não ter
    // login offline disponível do que guardar a senha protegida por uma chave fixa e
    // previsível (que qualquer um com acesso ao aparelho conseguiria reproduzir).
    return;
  }
  try{
    const key = await deriveCryptoKey(pin);
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const cipherBuf = await crypto.subtle.encrypt({name:'AES-GCM', iv}, key, new TextEncoder().encode(pass));
    const store = getLocalCredentialStore();
    store[email.toLowerCase()] = { iv: bufToB64(iv), cipher: bufToB64(cipherBuf), uid };
    localStorage.setItem('gcm_saved_creds', JSON.stringify(store));
    offlinePinMemoria = pin;
  }catch(e){ console.error('Não foi possível salvar credencial local para login offline', e); }
}
async function getLocalCredential(email, pin){
  const store = getLocalCredentialStore();
  const rec = store[(email||'').trim().toLowerCase()];
  if(!rec || !pin) return null;
  try{
    const key = await deriveCryptoKey(pin);
    const plainBuf = await crypto.subtle.decrypt({name:'AES-GCM', iv: b64ToBuf(rec.iv)}, key, b64ToBuf(rec.cipher));
    return { pass: new TextDecoder().decode(plainBuf), uid: rec.uid };
  }catch(e){
    // PIN errado também cai aqui: o AES-GCM rejeita a chave errada por conta própria.
    return null;
  }
}
async function attemptOfflineLogin(email, pass, pin, btn){
  if(!pin){
    showLoginError('Sem internet. Informe também o PIN local deste aparelho para entrar offline.');
    if(btn){ btn.disabled = false; btn.textContent = 'Entrar'; }
    return false;
  }
  const rec = await getLocalCredential(email, pin);
  if(rec && rec.pass === pass){
    lastKnownOnline = false;
    offlineAuthMode = true;
    offlinePinMemoria = pin;
    currentUser = { uid: rec.uid, email: email };
    showAppShell();
    showToast('🔴 Login offline — sem internet no momento. Os dados ficam salvos no aparelho e serão sincronizados quando a conexão voltar.');
    return true;
  }
  showLoginError('Sem internet e os dados não conferem com o último login salvo neste aparelho (confira e-mail, senha e PIN local).');
  if(btn){ btn.disabled = false; btn.textContent = 'Entrar'; }
  return false;
}
async function reauthenticateOnline(){
  if(!offlineAuthMode || !currentUser || !offlinePinMemoria) return;
  const rec = await getLocalCredential(currentUser.email, offlinePinMemoria);
  if(!rec) return;
  try{
    const cred = await auth.signInWithEmailAndPassword(currentUser.email, rec.pass);
    offlineAuthMode = false;
    currentUser = cred.user; // troca o usuário "de mentira" (montado só com o cache local) pelo usuário real do Firebase
    // CRÍTICO: enquanto a sessão era só local (login offline, sem token real do
    // Firebase), os listeners de dados (attachUnitListeners/attachHistoricoListeners)
    // já tinham sido ligados — e como as regras de segurança exigem "auth != null"
    // para ler qualquer coisa, eles tomaram "permissão negada" e o Firebase os
    // CANCELOU permanentemente (não tenta de novo sozinho). Sem isto aqui, o app
    // ficava preso mostrando "Sem conexão" pra sempre mesmo com a internet de volta,
    // porque cada vez que um desses listeners mortos "acordava" e apanhava de novo
    // com permissão negada, sobrescrevia o status de volta pra vermelho. Agora que
    // temos uma sessão de verdade, desliga e religa tudo do zero, já autenticado.
    detachUnitListeners();
    attachUnitListeners(currentUnit);
    detachHistoricoListeners();
    attachHistoricoListeners();
    // A busca da equipe (carregarEquipeDoLogin) usa .once('value') — se essa
    // tentativa rolou durante o login offline (sem token real do Firebase),
    // ela também tomou "permissão negada" das regras de segurança e, por ser
    // .once() e não .on(), NUNCA seria refeita sozinha — ficando presa em
    // "Equipe não configurada" pra sempre, mesmo com a sessão real já válida.
    // Busca de novo agora que a autenticação é de verdade.
    carregarEquipeDoLogin();
    showToast('🟢 Conexão restabelecida — sessão validada com o Firebase.');
  }catch(e){
    console.error('Falha ao revalidar sessão com o Firebase ao voltar a internet', e);
  }
}

/* ================= Timeout de segurança para escritas no Firebase =================
   Quando o aparelho está sem internet, uma escrita no Firebase (.set/.update/.remove)
   fica PENDENTE indefinidamente em vez de dar erro na hora — o que travava a tela
   (botão "Registrar" ficava girando pra sempre). Esta função corta a espera depois
   de um tempo curto e trata como se tivesse falhado, caindo no mesmo caminho que já
   salva o registro no aparelho e sincroniza depois. */
let lastKnownOnline = null; // true | false | null (ainda não sabemos)
function withOfflineTimeout(promise){
  const ms = lastKnownOnline === false ? 400 : 6000; // se já sabemos que está offline, nem espera — corta rápido
  return new Promise((resolve, reject) => {
    let done = false;
    const timer = setTimeout(() => {
      if(done) return;
      done = true;
      const err = new Error('Tempo esgotado esperando resposta do Firebase (provável falta de conexão).');
      err.code = 'TIMEOUT';
      reject(err);
    }, ms);
    promise.then(
      v => { if(done) return; done = true; clearTimeout(timer); resolve(v); },
      e => { if(done) return; done = true; clearTimeout(timer); reject(e); }
    );
  });
}

function mergeOverlay(list, type){
  const overlay = pendingOverlay[type] || {};
  const ids = new Set(list.map(o => String(o.id)));
  const merged = list
    .filter(o => overlay[o.id] !== null)
    .map(o => (overlay[o.id] && overlay[o.id] !== null) ? {...o, ...overlay[o.id]} : o);
  Object.keys(overlay).forEach(idStr => {
    if(overlay[idStr] !== null && !ids.has(idStr)) merged.push(overlay[idStr]);
  });
  return merged.sort(byCreatedDesc);
}

const TYPES = {
  bo:   { get ref(){ return REFS[currentUnit].bo; },    arr: () => mergeOverlay(occurrences, 'bo'),   label: 'Boletim de Ocorrência', prefix: 'BO' },
  ao:   { get ref(){ return REFS[currentUnit].ao; },    arr: () => mergeOverlay(aos, 'ao'),           label: 'Atendimento de Ocorrência',    prefix: 'AO' },
  rel:  { get ref(){ return REFS[currentUnit].rel; },   arr: () => mergeOverlay(relatorios, 'rel'),   label: 'Relatório Diário',      prefix: 'REL' },
  vist: { get ref(){ return REFS[currentUnit].vist; },  arr: () => mergeOverlay(vistorias, 'vist'),   label: 'Vistoria de Vtr',       prefix: 'VIST' },
  ronda:{ get ref(){ return REFS[currentUnit].ronda; }, arr: () => mergeOverlay(rondas, 'ronda'),     label: 'Ronda Predeterminada',  prefix: 'RONDA' }
};

/* ================= Autenticação (login individual por GCM) ================= */
function renderLogin(errorMsg){
  document.getElementById('tabsBar').style.display = 'none';
  const unitSwitchEl = document.getElementById('unitSwitch');
  if(unitSwitchEl) unitSwitchEl.style.display = 'none';
  document.getElementById('userArea').innerHTML = '';
  document.getElementById('connStatus').textContent = '';

  const app = document.getElementById('app');
  app.innerHTML = `
    <div class="login-wrap">
      <div class="login-card">
        <div class="login-seal"><img src="brasao.png" alt="Brasão GCM Matão"></div>
        <h2>Acesso restrito</h2>
        <div class="login-sub">Guarda Civil Municipal de Matão/SP — identifique-se com seu login individual</div>
        <div class="login-error ${errorMsg? 'show':''}" id="loginError">${errorMsg||''}</div>
        <div class="field"><label>E-mail de acesso</label><input type="text" id="loginEmail" autocomplete="username" placeholder="Ex: silva@gcmmatao.local"></div>
        <div class="field"><label>Senha</label><input type="password" id="loginPass" autocomplete="current-password"></div>
        <div class="field"><label>PIN local (4 a 6 dígitos)</label><input type="password" inputmode="numeric" pattern="[0-9]*" maxlength="6" id="loginPin" autocomplete="off" placeholder="Só é usado para login sem internet"></div>
        <div class="login-footnote" style="margin-top:-6px;">O PIN local protege o login sem internet neste aparelho. Defina um da sua preferência no seu primeiro acesso (com internet); nas próximas vezes, com ou sem internet, digite o mesmo PIN. Ele nunca é enviado à internet nem salvo em texto puro.</div>
        <button class="btn-login" id="loginBtn" onclick="doLogin()">Entrar</button>
        <div class="login-footnote">Acesso individual concedido pela administração da GCM Matão. Em caso de dúvida, procure o responsável pelo sistema.</div>
      </div>
    </div>
  `;
  document.getElementById('loginPass').addEventListener('keydown', (e) => { if(e.key==='Enter') doLogin(); });
  document.getElementById('loginPin').addEventListener('keydown', (e) => { if(e.key==='Enter') doLogin(); });
}

async function doLogin(){
  const email = document.getElementById('loginEmail').value.trim();
  const pass = document.getElementById('loginPass').value;
  const pinRaw = (document.getElementById('loginPin').value || '').trim();
  const btn = document.getElementById('loginBtn');
  if(!email || !pass){
    showLoginError('Preencha e-mail e senha.');
    return;
  }
  if(pinRaw && !/^\d{4,6}$/.test(pinRaw)){
    showLoginError('O PIN local deve ter de 4 a 6 números.');
    return;
  }
  btn.disabled = true;
  btn.textContent = 'Entrando…';

  if(typeof navigator!=='undefined' && navigator.onLine===false){
    // Sem internet detectada de cara — nem tenta o Firebase, vai direto pro login local.
    await attemptOfflineLogin(email, pass, pinRaw, btn);
    return;
  }

  try{
    // Limite de segurança: se o Firebase Auth não responder em 12s (nem sucesso
    // nem erro — por exemplo se o reCAPTCHA do App Check travar por trás dos
    // panos), corta a espera e mostra um erro em vez de girar pra sempre em
    // "Entrando…".
    const cred = await Promise.race([
      auth.signInWithEmailAndPassword(email, pass),
      new Promise((_, reject) => setTimeout(() => {
        const err = new Error('Tempo esgotado aguardando resposta do login.');
        err.code = 'auth/network-request-failed';
        reject(err);
      }, 12000))
    ]);
    // Só (re)grava a credencial local se um PIN foi digitado agora — deixar o campo em
    // branco simplesmente não mexe no acesso offline já configurado neste aparelho.
    if(pinRaw) await saveLocalCredential(email, pass, cred.user.uid, pinRaw);
  }catch(e){
    if(e.code === 'auth/network-request-failed'){
      const ok = await attemptOfflineLogin(email, pass, pinRaw, btn);
      if(ok) return;
      return;
    }
    let msg = 'Não foi possível entrar. Verifique e-mail e senha.';
    if(e.code === 'auth/invalid-email') msg = 'E-mail em formato inválido.';
    if(e.code === 'auth/user-not-found' || e.code === 'auth/invalid-credential') msg = 'Login não encontrado. Confira o e-mail ou procure o responsável pelo sistema.';
    if(e.code === 'auth/wrong-password') msg = 'Senha incorreta.';
    if(e.code === 'auth/too-many-requests') msg = 'Muitas tentativas. Aguarde alguns minutos e tente novamente.';
    showLoginError(msg);
    btn.disabled = false;
    btn.textContent = 'Entrar';
  }
}

function showLoginError(msg){
  const el = document.getElementById('loginError');
  if(!el) return;
  el.textContent = msg;
  el.classList.add('show');
}

function doLogout(){
  if(isListening && recognition) recognition.stop();
  // Desliga os listeners da unidade (VTR) e o de status de conexão desta
  // sessão sempre, com ou sem internet — antes, isso só acontecia no
  // caminho offline. No login normal (com internet), os listeners antigos
  // continuavam ativos em segundo plano, e o próximo login criava um novo
  // conjunto por cima deles: dados duplicados e o indicador de conexão
  // ficando instável a partir do segundo login.
  detachUnitListeners();
  if(connStatusRef){
    try{ connStatusRef.off('value'); }catch(e){}
    connStatusRef = null;
  }
  if(offlineAuthMode){
    // Sessão local (sem Firebase de verdade por trás) — precisa resetar o
    // estado manualmente, pois auth.signOut() não dispara onAuthStateChanged
    // aqui já que não havia uma sessão real do Firebase ativa.
    offlineAuthMode = false;
    currentUser = null;
    syncStarted = false;
    occurrences = []; aos = []; relatorios = []; vistorias = []; rondas = [];
    renderLogin();
  }
  offlinePinMemoria = null;
  auth.signOut();
}

function forgetLocalLogin(){
  if(!currentUser) return;
  const email = currentUser.email;
  if(!confirm(`Esquecer o login salvo neste aparelho para ${email}?\n\nDepois disso, este login só vai conseguir entrar novamente com internet.`)) return;
  try{
    const store = getLocalCredentialStore();
    delete store[email.toLowerCase()];
    localStorage.setItem('gcm_saved_creds', JSON.stringify(store));
  }catch(e){ console.error('Não foi possível remover a credencial local', e); }
  showToast('Login local esquecido neste aparelho.');
  doLogout();
}

function showAppShell(){
  document.getElementById('tabsBar').style.display = '';
  const unitSwitchEl = document.getElementById('unitSwitch');
  if(unitSwitchEl) unitSwitchEl.style.display = '';
  const label = currentUser.email.split('@')[0];
  document.getElementById('userArea').innerHTML = `
    <div class="user-badge">👤 ${label}${equipeAtual? ' · Equipe '+equipeAtual : ''}${offlineAuthMode? ' · <span style="color:#E38B93;">login offline</span>' : ''}</div>
    <div style="display:flex;gap:8px;justify-content:flex-end;">
      <button class="logout-link" onclick="forgetLocalLogin()" title="Remove a senha salva neste aparelho para login offline">Esquecer login</button>
      <button class="logout-link" onclick="doLogout()">Sair</button>
    </div>
  `;
  updateUnitUI();
  if(!syncStarted){
    syncStarted = true;
    initRealtimeSync();
  }
  carregarEquipeDoLogin();
  setView('bo_form');
}

function carregarEquipeDoLogin(){
  if(!currentUser) return;
  db.ref('team_logins/'+currentUser.uid).once('value').then(snap=>{
    const time = snap.val();
    if(time){
      equipeAtual = time;
      try{ localStorage.setItem('equipeAtual', time); }catch(e){}
    }
    const label = currentUser.email.split('@')[0];
    const userArea = document.getElementById('userArea');
    if(userArea){
      userArea.innerHTML = `
        <div class="user-badge">👤 ${label}${equipeAtual? ' · Equipe '+equipeAtual : ' · Equipe não configurada'}</div>
        <div style="display:flex;gap:8px;justify-content:flex-end;">
          <button class="logout-link" onclick="forgetLocalLogin()" title="Remove a senha salva neste aparelho para login offline">Esquecer login</button>
          <button class="logout-link" onclick="doLogout()">Sair</button>
        </div>
      `;
    }
    render();
  }).catch(e=>{
    console.error('Não foi possível carregar a equipe do login', e);
  });
}

let authStateResolved = false;
auth.onAuthStateChanged((user) => {
  authStateResolved = true;
  if(!user && offlineAuthMode){
    // Já estamos numa sessão local (login offline) — esse "sem sessão" do
    // Firebase é esperado nesse modo (nunca existiu uma sessão real ainda)
    // e não deve deslogar quem já está usando o app normalmente.
    return;
  }
  currentUser = user;
  if(user){
    offlineAuthMode = false; // sessão real confirmada pelo Firebase
    showAppShell();
  }else{
    syncStarted = false;
    occurrences = [];
    renderLogin();
  }
});
// Se o Firebase Auth demorar demais pra responder (comum ao abrir o app já
// sem internet, sem uma sessão restaurada rapidamente do armazenamento
// local), não deixa a tela travada em "Verificando login..." — mostra a
// tela de login normalmente, e o login offline salvo no aparelho continua
// funcionando por ali.
setTimeout(() => {
  if(!authStateResolved){
    console.warn('onAuthStateChanged demorou demais — provável falta de internet. Mostrando tela de login.');
    renderLogin();
  }
}, 4000);

function initRealtimeSync(){
  updateConnStatus('connecting');

  let lastForceReconnectAt = 0;
  // Sem esse intervalo mínimo entre uma reconexão forçada e outra, os vários
  // gatilhos abaixo (evento 'online', app voltar a ficar visível, e a
  // verificação periódica) podiam disparar goOffline()/goOnline() em cima um
  // do outro — e cada novo goOffline() no meio do caminho CANCELA a tentativa
  // de reconexão anterior que podia estar quase terminando (em rede de
  // celular fraca, o Firebase pode legitimamente levar bem mais que alguns
  // segundos para reabrir o soquete). Resultado: o app fica reiniciando a
  // reconexão pra sempre sem nunca deixar ela concluir — preso "offline" com
  // a internet já de volta. Este cooldown garante que, uma vez forçada uma
  // reconexão, ela tenha tempo de se estabelecer antes de qualquer outro
  // gatilho tentar de novo.
  const FORCE_RECONNECT_COOLDOWN_MS = 15000;
  function forceReconnect(motivo){
    const agora = Date.now();
    if(agora - lastForceReconnectAt < FORCE_RECONNECT_COOLDOWN_MS){
      console.warn('Reconexão forçada ignorada (ainda em cooldown, deixando a tentativa anterior terminar) — motivo:', motivo);
      return;
    }
    lastForceReconnectAt = agora;
    console.warn('Forçando reconexão do Firebase — motivo:', motivo);
    try{
      firebase.database().goOffline();
      setTimeout(() => { try{ firebase.database().goOnline(); }catch(e){} }, 300);
    }catch(e){ console.error('Falha ao forçar reconexão do Firebase:', e); }
  }
  // IMPORTANTE: não força goOffline()/goOnline() aqui no início de toda
  // sessão. Isso já foi tentado antes (ver histórico), mas causava o
  // problema oposto: um login novo já é uma conexão nova e válida, e forçar
  // uma queda-e-reconexão bem nesse momento colocava a busca da equipe
  // (carregarEquipeDoLogin, logo abaixo em showAppShell) e os listeners da
  // unidade para tentar rodar no meio dessa queda proposital — resultando
  // em "Equipe não configurada" e "Sem conexão" logo após o login,
  // especialmente do segundo login em diante (quando a reconexão da sessão
  // anterior podia ainda estar em andamento). A reconexão forçada continua
  // existindo abaixo, mas só reage a sinais reais de que a conexão ficou
  // presa (app voltou a ficar visível, evento 'online' do navegador,
  // checagem periódica) — nunca de forma incondicional a cada login.

  // Desliga qualquer listener de conexão de uma sessão anterior antes de
  // criar um novo — sem isso, cada login (sair e entrar de novo, sem
  // recarregar a página) somava mais um listener em cima dos antigos.
  if(connStatusRef){
    try{ connStatusRef.off('value'); }catch(e){}
  }
  connStatusRef = db.ref('.info/connected');
  connStatusRef.on('value', (snap) => {
    const online = snap.val() === true;
    lastKnownOnline = online;
    updateConnStatus(online ? 'online' : 'offline');
    if(online){
      reauthenticateOnline();
      flushQueue();
    }
  });

  if(!window._gcmFlushInterval){
    window._gcmFlushInterval = setInterval(flushQueue, 20000);
  }

  /* O navegador às vezes detecta a internet de volta (evento 'online') antes
     — ou até sem nunca avisar — o próprio Firebase, que fica preso tentando
     reconectar o soquete antigo, principalmente depois de modo avião, troca
     de rede (Wi-Fi <-> dados) ou o app ficar muito tempo em segundo plano no
     celular. Nesses casos o app fica "preso" mostrando offline mesmo com
     internet funcionando, e nada é sincronizado. Para evitar isso, força o
     Firebase a largar o soquete velho e abrir um novo (goOffline + goOnline)
     em vários gatilhos diferentes, em vez de confiar só num sinal. */

  if(!window._gcmOnlineListenerAttached){
    window._gcmOnlineListenerAttached = true;

    // Gatilho 1: o navegador avisou explicitamente que a conexão voltou.
    window.addEventListener('online', () => forceReconnect('evento online do navegador'));
    window.addEventListener('offline', () => {
      lastKnownOnline = false;
      updateConnStatus('offline');
    });

    // Gatilho 2: o app voltou a ficar visível (usuário voltou pro app depois
    // de mexer no modo avião, trocar de app, ou o celular travar a tela) —
    // muito mais confiável em Android do que esperar o evento 'online', que
    // às vezes não dispara enquanto a aba/app está em segundo plano.
    document.addEventListener('visibilitychange', () => {
      if(document.visibilityState === 'visible'){
        forceReconnect('app voltou a ficar visível');
      }
    });

    // Gatilho 3 (rede de segurança final): NÃO depende do status que o
    // próprio Firebase reporta (que é justamente o que pode ficar preso
    // errado) — depende só de sinais que não passam pelo Firebase: o
    // navegador diz estar online. Antes, essa rede de segurança só agia
    // quando havia registros pendentes na fila — então se a pessoa só
    // estava consultando dados (sem escrever nada) quando a internet caiu
    // e voltou, e nem o evento 'online' nem o 'visibilitychange' dispararam
    // (comum no Android/Chrome com o app parado na mesma tela em segundo
    // plano), o app ficava preso mostrando "Sem conexão" para sempre, mesmo
    // com internet de volta. Agora força a reconexão sempre que o Firebase
    // ainda estiver marcado como offline e o navegador disser que há
    // internet — com ou sem fila pendente — até o próprio '.info/connected'
    // confirmar que voltou (nesse ponto lastKnownOnline vira true e este
    // gatilho para de agir sozinho).
    setInterval(() => {
      const browserOnline = (typeof navigator === 'undefined') || navigator.onLine !== false;
      if(browserOnline && lastKnownOnline === false){
        forceReconnect('navegador online mas Firebase ainda marcado offline');
      }
    }, 10000);
  }

  attachUnitListeners(currentUnit);
  attachHistoricoListeners();
}

/* Assinaturas 'on value' ativas no momento, para podermos desligar (.off) ao trocar de unidade
   (VTR Principal <-> VTR Auxiliar) sem misturar dados de uma guarnição na outra. */
let activeUnitRefs = null;
/* Corrige registros antigos que ficaram com a marca "pendente" gravada
   permanentemente na nuvem (bug já corrigido na gravação, mas registros
   sincronizados antes da correção precisam ser limpos uma vez). */
function cleanupStalePendingFlag(ref, list){
  (list||[]).forEach(item => {
    if(item && item.pendingSync === true){
      ref.child(String(item.id)).update({ pendingSync: null }).catch(()=>{});
    }
  });
}
/* Quantidade de registros mais recentes buscados no carregamento rápido
   inicial (ver fastLoadRecent abaixo). Não limita o que a pessoa enxerga —
   é só o que chega primeiro, pra tela não ficar lenta conforme o histórico
   cresce. Os listeners .on('value') logo abaixo continuam trazendo o
   histórico completo por trás, em segundo plano. */
const FAST_LOAD_LIMIT = 150;

/* Busca rapidamente só os registros mais recentes (por criadoTs) de uma
   coleção, pra pintar a tela assim que possível. Quando o listener .on
   completo (histórico inteiro) responder, ele substitui esses dados pelos
   completos automaticamente — a pessoa não perde acesso a nada, só não
   fica esperando o histórico inteiro baixar pra começar a usar o app.
   Se o histórico completo já tiver chegado primeiro (fullLoadedFlags),
   o resultado da busca rápida é descartado — nunca "encolhe" a lista. */
function fastLoadRecent(ref, fullLoadedFlags, key, onData){
  ref.orderByChild('criadoTs').limitToLast(FAST_LOAD_LIMIT).once('value')
    .then(snapshot => {
      if(fullLoadedFlags[key]) return; // histórico completo já chegou, ignora
      const data = snapshot.val() || {};
      onData(Object.values(data).sort(byCreatedDesc));
      safeRender();
    })
    .catch(() => { /* segue normalmente pelo listener completo abaixo */ });
}

function attachUnitListeners(unit){
  const refs = REFS[unit];
  activeUnitRefs = refs;

  // Mostra imediatamente o que já foi salvo no aparelho, antes mesmo de
  // saber se há internet — assim a tela nunca fica vazia ao abrir offline.
  occurrences = loadDataCache(unit, 'bo').sort(byCreatedDesc);
  aos         = loadDataCache(unit, 'ao').sort(byCreatedDesc);
  relatorios  = loadDataCache(unit, 'rel').sort(byCreatedDesc);
  vistorias   = loadDataCache(unit, 'vist').sort(byCreatedDesc);
  rondas      = loadDataCache(unit, 'ronda').sort(byCreatedDesc);
  render();

  // Marca, por tipo de registro, se o histórico completo já chegou —
  // usado por fastLoadRecent pra nunca sobrescrever dados completos com
  // o lote parcial (evita a lista "encolher" caso o completo responda
  // primeiro que o rápido).
  const fullLoaded = { bo:false, ao:false, rel:false, vist:false, ronda:false };

  // Carregamento rápido: traz só os registros mais recentes primeiro, pra
  // tela ficar utilizável rapidamente mesmo com um histórico grande. O
  // histórico completo (para consulta de antecedentes e listas completas)
  // continua chegando pelos listeners .on('value') logo abaixo.
  fastLoadRecent(refs.bo,    fullLoaded, 'bo',    list => { occurrences = list; });
  fastLoadRecent(refs.ao,    fullLoaded, 'ao',    list => { aos = list; });
  fastLoadRecent(refs.rel,   fullLoaded, 'rel',   list => { relatorios = list; });
  fastLoadRecent(refs.vist,  fullLoaded, 'vist',  list => { vistorias = list; });
  fastLoadRecent(refs.ronda, fullLoaded, 'ronda', list => { rondas = list; });

  refs.bo.on('value', (snapshot) => {
    fullLoaded.bo = true;
    const data = snapshot.val() || {};
    occurrences = Object.values(data).sort(byCreatedDesc);
    saveDataCache(unit, 'bo', occurrences);
    cleanupStalePendingFlag(refs.bo, occurrences);
    firebaseReady = true;
    safeRender();
  }, (error) => {
    console.error(error);
    updateConnStatus('offline');
  });

  refs.ao.on('value', (snapshot) => {
    fullLoaded.ao = true;
    aos = Object.values(snapshot.val() || {}).sort(byCreatedDesc);
    saveDataCache(unit, 'ao', aos);
    cleanupStalePendingFlag(refs.ao, aos);
    safeRender();
  }, (error) => console.error(error));

  refs.rel.on('value', (snapshot) => {
    fullLoaded.rel = true;
    relatorios = Object.values(snapshot.val() || {}).sort(byCreatedDesc);
    saveDataCache(unit, 'rel', relatorios);
    cleanupStalePendingFlag(refs.rel, relatorios);
    safeRender();
  }, (error) => console.error(error));

  refs.vist.on('value', (snapshot) => {
    fullLoaded.vist = true;
    vistorias = Object.values(snapshot.val() || {}).sort(byCreatedDesc);
    saveDataCache(unit, 'vist', vistorias);
    cleanupStalePendingFlag(refs.vist, vistorias);
    safeRender();
  }, (error) => console.error(error));

  refs.ronda.on('value', (snapshot) => {
    fullLoaded.ronda = true;
    rondas = Object.values(snapshot.val() || {}).sort(byCreatedDesc);
    saveDataCache(unit, 'ronda', rondas);
    cleanupStalePendingFlag(refs.ronda, rondas);
    safeRender();
  }, (error) => console.error(error));
}
function detachUnitListeners(){
  if(!activeUnitRefs) return;
  Object.values(activeUnitRefs).forEach(ref => ref.off('value'));
  activeUnitRefs = null;
}

/* ================= Troca entre VTR Principal e VTR Auxiliar =================
   Cada unidade tem sua própria árvore no banco (ver REFS) e seu próprio overlay
   offline (ver pendingOverlayStore). Trocar de unidade desliga os listeners da
   unidade anterior, limpa os dados em memória e assina os dados da nova unidade. */
function switchUnit(unit){
  if(unit !== 'principal' && unit !== 'auxiliar') return;
  if(unit === currentUnit){ setView('bo_form'); return; }

  detachUnitListeners();
  currentUnit = unit;
  try{ localStorage.setItem('gcm_unit', unit); }catch(e){}
  pendingOverlay = pendingOverlayStore[currentUnit];

  // Limpa os dados da unidade anterior enquanto os da nova unidade carregam.
  occurrences = []; aos = []; relatorios = []; vistorias = []; rondas = [];
  firebaseReady = false;

  // Encerra qualquer edição/formulário em andamento — os dois contextos não se misturam.
  editingType = null; editingId = null; formPrefill = null;
  envolvidos = []; envolvidoAssinaturas = {}; envolvidoSeq = 0;
  providenciaState = {}; relAssinaturas = {};
  aoSubView = null; relSubView = null;
  detailId = null;
  plantaoAbertoId = plantaoAbertoIdStore[currentUnit];
  relAbertoId = relAbertoIdStore[currentUnit];

  attachUnitListeners(currentUnit);
  updateUnitUI();
  setView('bo_form');
  showToast(currentUnit==='auxiliar' ? 'Você está registrando na VTR AUXILIAR.' : 'Você voltou para a VTR Principal.');
}

function updateUnitUI(){
  const btnP = document.getElementById('tab_unit_principal');
  const btnA = document.getElementById('tab_unit_auxiliar');
  if(btnP) btnP.classList.toggle('active', currentUnit==='principal');
  if(btnA){
    btnA.classList.toggle('active', currentUnit==='auxiliar');
    btnA.classList.toggle('aux', currentUnit==='auxiliar');
  }
  const banner = document.getElementById('unitBanner');
  if(banner){
    banner.innerHTML = currentUnit==='auxiliar'
      ? `<div class="unit-banner">🚓 Você está registrando na VTR AUXILIAR — estes registros ficam separados da VTR Principal.</div>`
      : '';
  }
}

async function saveOccurrence(occ){
  try{
    await withOfflineTimeout(REFS[currentUnit].bo.child(String(occ.id)).set(occ));
  }catch(e){
    console.error('Falha ao salvar', e);
    showToast('Erro ao salvar na nuvem. Verifique sua conexão e tente novamente.');
    throw e;
  }
}

async function deleteOccurrenceRemote(id){
  try{
    await withOfflineTimeout(REFS[currentUnit].bo.child(String(id)).remove());
  }catch(e){
    console.error('Falha ao excluir', e);
    showToast('Erro ao excluir. Verifique sua conexão.');
    throw e;
  }
}

function updateConnStatus(state){
  const el = document.getElementById('connStatus');
  if(!el) return;
  if(state === 'online'){
    el.innerHTML = '🟢 Sincronizado em tempo real';
    el.style.color = '#8FCB9C';
  } else if(state === 'connecting'){
    el.innerHTML = '🟡 Conectando…';
    el.style.color = '#E3C56B';
  } else {
    el.innerHTML = '🔴 Sem conexão — os registros serão sincronizados quando a internet voltar';
    el.style.color = '#E38B93';
  }
}

function nextProtocol(){
  return nextProtocolFor('BO', occurrences);
}
function nextProtocolFor(prefix, list){
  const year = new Date().getFullYear();
  const unitTag = currentUnit==='auxiliar' ? '-AUX' : '';
  const count = list.filter(o => (o.protocolo||'').includes('-'+year+'-')).length + 1;
  return `${prefix}${unitTag}-GCM-MTO-${year}-${String(count).padStart(4,'0')}`;
}

/* ================= Clock ================= */
function tickClock(){
  const now = new Date();
  document.getElementById('clock').textContent = now.toLocaleTimeString('pt-BR');
  document.getElementById('dateLabel').textContent = now.toLocaleDateString('pt-BR',{weekday:'long',day:'2-digit',month:'long',year:'numeric'});
}
setInterval(tickClock,1000);

/* ================= Toast ================= */
let toastTimer;
function showToast(msg){
  const t = document.getElementById('toast');
  document.getElementById('toastMsg').textContent = msg;
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(()=>t.classList.remove('show'), 3200);
}

/* ================= Envolvidos ================= */
/* Alguns botões (ex.: "+ Testemunha", "Remover") precisam redesenhar a tela
   inteira porque mudam a quantidade de cards de envolvido, mas isso reconstrói
   também os campos do topo (Data, natureza, endereço...) a partir do estado
   salvo — apagando o que a pessoa já tinha digitado e ainda não tinha sido
   sincronizado. Esta função guarda o valor atual de cada campo com id antes
   de redesenhar e devolve esse valor para o campo correspondente depois,
   preservando tudo o que já estava preenchido. */
function rerenderPreservandoCampos(fn){
  const app = document.getElementById('app');
  const snapshot = {};
  if(app){
    app.querySelectorAll('input[id], select[id], textarea[id]').forEach(el=>{
      snapshot[el.id] = (el.type==='checkbox'||el.type==='radio') ? {checked:el.checked} : {value:el.value};
    });
  }
  fn();
  Object.keys(snapshot).forEach(id=>{
    const el = document.getElementById(id);
    if(!el) return;
    const snap = snapshot[id];
    if('checked' in snap) el.checked = snap.checked; else el.value = snap.value;
  });
}

function addEnvolvido(tipo){
  envolvidoSeq++;
  envolvidos.push({
    id: envolvidoSeq, tipo: tipo || 'Comunicante', nome:'', rg:'', cpf:'',
    nascimento:'', filiacao:'', endereco:'', bairro:'', cidade:'', telefone:'', lesao:'nao', obs:'',
    profissao:'', estadoCivil:'', relacao:'', relato:'', assinatura:'',
    cutis:'', nacionalidade:'', naturalidade:'', sexo:'', nomeSocial:'',
    analfabeto:false, assinadoPor:'', digital:''
  });
  rerenderPreservandoCampos(render);
}
function removeEnvolvido(id){
  envolvidos = envolvidos.filter(e=>e.id!==id);
  delete envolvidoAssinaturas[id];
  rerenderPreservandoCampos(render);
}
function updateEnvolvido(id, field, value){
  const e = envolvidos.find(x=>x.id===id);
  if(e) e[field]=value;
}
function syncEnvolvidosFromDOM(){
  envolvidos.forEach(e=>{
    const el = document.getElementById('env_relato_'+e.id);
    if(el) e.relato = el.value;
  });
}

/* ================= Consulta de Antecedentes ================================
   Objetivo: ao qualificar alguém (nome, data de nascimento ou documento) em
   qualquer B.O. ou A.O., o sistema avisa — sem travar o preenchimento — se
   essa pessoa já apareceu antes em QUALQUER plantão já registrado, de
   qualquer uma das duas guarnições (VTR Principal e VTR Auxiliar), e mostra
   o motivo (natureza da ocorrência). Também existe uma aba própria
   ("🔎 Consulta de Pessoas") para buscar isso a qualquer momento.

   Para isso mantemos, além dos dados da guarnição ativa (occurrences/aos,
   usados nos formulários e na lista), uma cópia somente-leitura e sempre
   atualizada dos B.O. e A.O. das DUAS guarnições — pessoasHistorico. Essas
   assinaturas ficam ativas o tempo todo (não são desligadas ao trocar de
   VTR em switchUnit), pois servem só de índice de consulta. */
let pessoasHistorico = {
  principal: { bo: [], ao: [] },
  auxiliar:  { bo: [], ao: [] }
};
let pessoasHistoricoPronto = false; // (fica true assim que ao menos uma leitura completa)
function attachHistoricoListeners(){
  // Desliga qualquer ouvinte anterior antes de religar — evita duplicar
  // ouvintes (o que faria os alertas de antecedentes processarem os mesmos
  // dados várias vezes) toda vez que essa função for chamada de novo,
  // por exemplo ao revalidar a sessão em reauthenticateOnline().
  detachHistoricoListeners();
  ['principal','auxiliar'].forEach(unit=>{
    REFS[unit].bo.on('value', snap=>{
      pessoasHistorico[unit].bo = Object.values(snap.val()||{});
      pessoasHistoricoPronto = true;
      if(currentView==='antecedentes') renderAntecedentesTab();
      refreshTodosAlertasAntecedentes();
    }, ()=>{});
    REFS[unit].ao.on('value', snap=>{
      pessoasHistorico[unit].ao = Object.values(snap.val()||{});
      pessoasHistoricoPronto = true;
      if(currentView==='antecedentes') renderAntecedentesTab();
      refreshTodosAlertasAntecedentes();
    }, ()=>{});
  });
}
function detachHistoricoListeners(){
  ['principal','auxiliar'].forEach(unit=>{
    REFS[unit].bo.off('value');
    REFS[unit].ao.off('value');
  });
}

function normalizarTexto(s){
  return (s||'').toString().normalize('NFD').replace(/[\u0300-\u036f]/g,'')
    .trim().toUpperCase().replace(/\s+/g,' ');
}
function normalizarDocumento(s){ return (s||'').toString().replace(/\D/g,''); }
function nascimentoCanonico(s){
  // aceita DD/MM/AAAA (digitado, novo padrão) e AAAA-MM-DD (registros antigos
  // do seletor nativo) e devolve sempre AAAAMMDD, para comparar corretamente.
  if(!s) return '';
  const v = s.toString().trim();
  if(v.includes('/')){
    const [d,m,y] = v.split('/');
    if(d&&m&&y) return y.padStart(4,'0')+m.padStart(2,'0')+d.padStart(2,'0');
  } else if(v.includes('-')){
    const [y,m,d] = v.split('-');
    if(y&&m&&d) return y.padStart(4,'0')+m.padStart(2,'0')+d.padStart(2,'0');
  }
  return v.replace(/\D/g,'');
}

/* Achata todos os B.O. (envolvidos no topo) e A.O. (envolvidos dentro de
   cada atendimento) das duas guarnições numa lista única de "qualificações". */
function coletarTodasQualificacoes(){
  const out = [];
  ['principal','auxiliar'].forEach(unit=>{
    const unidadeLabel = unit==='principal' ? 'VTR Principal' : 'VTR Auxiliar';
    (pessoasHistorico[unit].bo||[]).forEach(o=>{
      (o.envolvidos||[]).forEach(e=>{
        if(!e || (!e.nome && !e.rg && !e.cpf)) return;
        out.push({
          nome:e.nome, nascimento:e.nascimento, rg:e.rg, cpf:e.cpf, papel:e.tipo,
          motivo:esc(o.natureza) || esc(o.naturezaDesc) || '(natureza não informada)',
          data:o.data, endereco:esc(o.endereco), bairro:esc(o.bairro),
          origem:'B.O.', protocolo:o.protocolo, unidade:unidadeLabel,
          recordId:o.id, recordTipo:'bo', unitKey:unit
        });
      });
    });
    (pessoasHistorico[unit].ao||[]).forEach(o=>{
      (o.atendimentos||[]).forEach(at=>{
        (at.envolvidos||[]).forEach(e=>{
          if(!e || (!e.nome && !e.rg && !e.cpf)) return;
          out.push({
            nome:e.nome, nascimento:e.nascimento, rg:e.rg, cpf:e.cpf, papel:e.tipo,
            motivo:at.natureza || '(natureza não informada)',
            data:o.data, endereco:at.endereco, bairro:at.bairro,
            origem:'A.O.', protocolo:o.protocolo, unidade:unidadeLabel,
            recordId:o.id, recordTipo:'ao', unitKey:unit
          });
        });
      });
    });
  });
  return out;
}

/* Busca por nome, data de nascimento e/ou documento (RG ou CPF). Qualquer um
   dos três campos pode vir vazio. Documento é o critério mais forte (basta
   ele bater); nome exige, quando a data de nascimento também foi informada
   dos dois lados, que ela também bata — evita alarme falso por homônimo. */
function buscarAntecedentes({nome, nascimento, documento}){
  const nomeN = normalizarTexto(nome);
  const nascN = nascimentoCanonico(nascimento);
  const docN = normalizarDocumento(documento);
  if(!nomeN && !nascN && !docN) return [];
  return coletarTodasQualificacoes().filter(q=>{
    if(docN && docN.length>=5){
      if(normalizarDocumento(q.rg)===docN || normalizarDocumento(q.cpf)===docN) return true;
    }
    if(nomeN){
      const qNome = normalizarTexto(q.nome);
      if(qNome && qNome===nomeN){
        const qNasc = nascimentoCanonico(q.nascimento);
        if(!nascN || !qNasc || qNasc===nascN) return true;
      }
    }
    return false;
  });
}

/* ---- Alerta discreto dentro do próprio card do envolvido (B.O. e A.O.) ---- */
function checarAntecedente(envolvidoId){
  const e = envolvidos.find(x=>x.id===envolvidoId);
  const box = document.getElementById('alerta_antecedente_'+envolvidoId);
  if(!e || !box) return;
  if(!e.nome && !e.nascimento && !e.rg && !e.cpf){ box.innerHTML=''; return; }
  let resultados = buscarAntecedentes({nome:e.nome, nascimento:e.nascimento, documento:e.rg});
  if(e.cpf){
    resultados = resultados.concat(buscarAntecedentes({nome:e.nome, nascimento:e.nascimento, documento:e.cpf}));
  }
  // remove duplicados (mesmo protocolo+registro pode ter batido pelo rg e pelo cpf)
  const vistos = new Set();
  resultados = resultados.filter(r=>{
    const chave = r.recordTipo+'_'+r.recordId+'_'+r.origem;
    if(vistos.has(chave)) return false;
    vistos.add(chave); return true;
  });
  // não conta o próprio registro que está sendo editado agora
  resultados = resultados.filter(r => !(editingId && editingType && r.recordId===editingId && r.recordTipo===editingType));
  if(resultados.length===0){ box.innerHTML=''; return; }
  resultados.sort((a,b)=> new Date(b.data||0) - new Date(a.data||0));
  const itens = resultados.slice(0,5).map(r=>`
    <div class="antecedente-item" onclick="abrirDetalheAntecedente('${r.unitKey}','${r.recordTipo}','${r.recordId}')" title="Toque para consultar este registro sem sair desta tela">
      <strong>${formatDateBR(r.data)}</strong> — ${esc(r.motivo)}
      <span class="antecedente-meta">${esc(r.origem)} · qualificado(a) como ${esc(r.papel||'—')} · ${esc(r.unidade)}${r.protocolo? ' · '+esc(r.protocolo):''}</span>
      <span class="antecedente-item-link">🔎 Toque para ver o registro completo</span>
    </div>
  `).join('');
  box.innerHTML = `
    <div class="antecedente-alert">
      ⚠️ <strong>Esta pessoa já foi qualificada antes</strong> — ${resultados.length} registro${resultados.length>1?'s':''} encontrado${resultados.length>1?'s':''}:
      <div class="antecedente-list">${itens}</div>
    </div>
  `;
}
function refreshTodosAlertasAntecedentes(){
  if(!Array.isArray(envolvidos)) return;
  envolvidos.forEach(e=> checarAntecedente(e.id));
}

function renderEnvolvidoDetalhado(e){
  return `
    <div class="antecedente-modal-envolvido-full">
      <div class="antecedente-modal-envolvido-head">${esc(e.nome||'(sem nome)')}${e.nomeSocial? ' · Nome social: '+esc(e.nomeSocial):''} <span class="antecedente-tag">${esc(e.tipo||'—')}</span></div>
      <div class="antecedente-modal-grid">
        ${e.nascimento? `<div><strong>Nascimento:</strong> ${formatDateBR(e.nascimento)}</div>`:''}
        ${e.sexo? `<div><strong>Sexo:</strong> ${esc(e.sexo)}</div>`:''}
        ${e.rg? `<div><strong>RG:</strong> ${esc(e.rg)}</div>`:''}
        ${e.cpf? `<div><strong>CPF:</strong> ${esc(e.cpf)}</div>`:''}
        ${e.telefone? `<div><strong>Telefone:</strong> ${esc(e.telefone)}</div>`:''}
        ${e.filiacao? `<div><strong>Filiação:</strong> ${esc(e.filiacao)}</div>`:''}
        ${e.endereco? `<div><strong>Endereço:</strong> ${esc(e.endereco)}</div>`:''}
        ${e.bairro? `<div><strong>Bairro:</strong> ${esc(e.bairro)}</div>`:''}
        ${e.cidade? `<div><strong>Cidade:</strong> ${esc(e.cidade)}</div>`:''}
        ${e.cutis? `<div><strong>Cútis:</strong> ${esc(e.cutis)}</div>`:''}
        ${e.nacionalidade? `<div><strong>Nacionalidade:</strong> ${esc(e.nacionalidade)}</div>`:''}
        ${e.naturalidade? `<div><strong>Naturalidade:</strong> ${esc(e.naturalidade)}</div>`:''}
        ${e.profissao? `<div><strong>Profissão:</strong> ${esc(e.profissao)}</div>`:''}
        ${e.estadoCivil? `<div><strong>Estado civil:</strong> ${esc(e.estadoCivil)}</div>`:''}
        ${e.lesao==='sim'? `<div><strong>Lesão aparente:</strong> Sim</div>`:''}
        ${e.relacao? `<div><strong>Relação:</strong> ${esc(e.relacao)}</div>`:''}
      </div>
      ${e.obs? `<div style="margin-top:4px;"><strong>Obs.:</strong> ${esc(e.obs)}</div>`:''}
      ${e.relato? `<div style="margin-top:4px;"><strong>Relato:</strong> ${esc(e.relato)}</div>`:''}
      ${e.bnmpResultado==='procurado' ? `<div class="antecedente-alert bnmp-alert" style="margin-top:6px;">🚨 Consta mandado em aberto no BNMP (informado manualmente nesta consulta).</div>`:''}
      ${e.assinatura ? `<div style="margin-top:6px;"><strong>Assinatura:</strong><br><img src="${e.assinatura}" style="max-width:220px;border:1px solid var(--line);border-radius:6px;background:#fff;"></div>` : ''}
      ${e.digital ? `<div style="margin-top:6px;"><strong>Impressão digital:</strong><br><img src="${e.digital}" style="max-width:120px;border:1px solid var(--line);border-radius:6px;background:#fff;"></div>` : ''}
    </div>
  `;
}

/* ---- Prévia do registro anterior, em modal, sem sair da tela / sem perder
   o que está sendo preenchido agora (não navega para outra aba). ---- */
function abrirDetalheAntecedente(unitKey, recordTipo, recordId){
  const modal = document.getElementById('antecedenteModal');
  if(!modal) return;
  const lista = (pessoasHistorico[unitKey] && pessoasHistorico[unitKey][recordTipo]) || [];
  const registro = lista.find(r=> String(r.id)===String(recordId));
  const unidadeLabel = unitKey==='principal' ? 'VTR Principal' : 'VTR Auxiliar';
  if(!registro){
    modal.innerHTML = `
      <div class="antecedente-modal-box">
        <div class="antecedente-modal-head"><h3>Registro não encontrado</h3><button type="button" class="antecedente-modal-close" onclick="fecharAntecedenteModal()">✕</button></div>
        <div class="antecedente-modal-body">Este registro não está mais disponível no histórico carregado neste aparelho.</div>
      </div>`;
    modal.classList.add('show');
    return;
  }
  let corpo = '';
  if(recordTipo==='bo'){
    corpo = `
      <div class="antecedente-modal-grid">
        <div><strong>Protocolo:</strong> ${esc(registro.protocolo||'—')}</div>
        <div><strong>Status:</strong> ${esc(registro.status||'—')}</div>
        <div><strong>Data:</strong> ${formatDateBR(registro.data)}</div>
        <div><strong>Horário:</strong> ${esc(registro.horaInicio||'—')}${registro.horaFim? ' às '+esc(registro.horaFim):''}</div>
        <div><strong>Equipe:</strong> ${esc(registro.equipe||'—')}</div>
        <div><strong>Viatura:</strong> ${esc(registro.viatura||'—')}</div>
        <div><strong>GCMs:</strong> ${esc(registro.gcms||'—')}</div>
        <div><strong>Origem:</strong> ${esc(registro.origem||'—')}</div>
      </div>
      <div style="margin-top:10px;"><strong>Endereço:</strong> ${esc(registro.endereco||'—')}${registro.bairro? ' — '+esc(registro.bairro):''}${registro.complemento? ' ('+esc(registro.complemento)+')':''}</div>
      <div style="margin-top:6px;"><strong>Natureza:</strong> ${esc(registro.natureza || registro.naturezaDesc || '—')}</div>
      ${registro.historico ? `<div style="margin-top:6px;"><strong>Histórico:</strong> ${esc(registro.historico)}</div>` : ''}
      ${(registro.providencias && registro.providencias.length) ? `<div style="margin-top:6px;"><strong>Providências:</strong> ${registro.providencias.map(p=>esc(p)).join(', ')}</div>` : ''}
      ${registro.material ? `<div style="margin-top:6px;"><strong>Material apreendido:</strong> ${esc(registro.material)}${registro.entregue? ' — entregue a: '+esc(registro.entregue):''}</div>` : ''}
      ${registro.respNome ? `<div style="margin-top:6px;"><strong>Responsável pelo registro:</strong> ${esc(registro.respNome)}${registro.respMat? ' — mat. '+esc(registro.respMat):''}${registro.respGrad? ' ('+esc(registro.respGrad)+')':''}</div>` : ''}
      <div style="margin-top:14px;"><strong>Envolvidos (${(registro.envolvidos||[]).length}):</strong></div>
      ${(registro.envolvidos||[]).map(e=>renderEnvolvidoDetalhado(e)).join('') || '<div>—</div>'}
      ${(registro.anexos && registro.anexos.length) ? `
        <div style="margin-top:14px;"><strong>Anexos (${registro.anexos.length}):</strong></div>
        <div class="antecedente-modal-anexos">${registro.anexos.map(a=>`<img src="${a.dataUrl}" alt="${esc(a.name||'anexo')}">`).join('')}</div>
      ` : ''}
    `;
  } else {
    corpo = `
      <div class="antecedente-modal-grid">
        <div><strong>Protocolo:</strong> ${esc(registro.protocolo||'—')}</div>
        <div><strong>Status do plantão:</strong> ${esc(registro.status||'—')}</div>
        <div><strong>Data:</strong> ${formatDateBR(registro.data)}</div>
        <div><strong>Equipe:</strong> ${esc(registro.equipe||'—')}</div>
        <div><strong>Viatura:</strong> ${esc(registro.viatura||'—')}</div>
        <div><strong>GCMs:</strong> ${esc(registro.gcms||'—')}</div>
      </div>
      <div style="margin-top:14px;"><strong>Atendimentos (${(registro.atendimentos||[]).length}):</strong></div>
      ${(registro.atendimentos||[]).map((at,i)=>`
        <div class="antecedente-modal-atendimento">
          <div><strong>Nº ${String(at.numero||i+1).padStart(2,'0')} — ${esc(at.natureza||'—')}</strong></div>
          <div>${esc(at.endereco||'—')}${at.bairro? ' — '+esc(at.bairro):''} · ${esc(at.horaInicio||'—')}${at.horaFim? ' às '+esc(at.horaFim):''}</div>
          ${at.historico? `<div style="margin-top:4px;">${esc(at.historico)}</div>`:''}
          ${(at.envolvidos||[]).map(e=>renderEnvolvidoDetalhado(e)).join('')}
          ${(at.anexos && at.anexos.length) ? `<div class="antecedente-modal-anexos">${at.anexos.map(a=>`<img src="${a.dataUrl}" alt="${esc(a.name||'anexo')}">`).join('')}</div>` : ''}
        </div>
      `).join('') || '<div>—</div>'}
    `;
  }
  modal.innerHTML = `
    <div class="antecedente-modal-box">
      <div class="antecedente-modal-head">
        <h3>${recordTipo==='bo'?'B.O.':'A.O.'} anterior — ${esc(unidadeLabel)}</h3>
        <button type="button" class="antecedente-modal-close" onclick="fecharAntecedenteModal()">✕</button>
      </div>
      <div class="antecedente-modal-body">${corpo}</div>
      <div class="antecedente-modal-foot">Ficha completa deste registro — consulta apenas para leitura, o que você está preenchendo agora continua intacto.</div>
    </div>
  `;
  modal.classList.add('show');
}
function fecharAntecedenteModal(){
  const modal = document.getElementById('antecedenteModal');
  if(modal){ modal.classList.remove('show'); modal.innerHTML=''; }
}

/* ================= Verificação de mandados em aberto no BNMP =================
   O BNMP (Banco Nacional de Medidas Penais e Prisões, do CNJ) não disponibiliza
   um serviço público de busca automática por nome que este aplicativo possa
   chamar sozinho — o acesso automatizado (API) exige uma chave institucional
   solicitada diretamente ao CNJ. Por isso o app abre a consulta pública oficial
   em outra aba (o agente digita lá o nome/CPF da pessoa) e guarda aqui o
   resultado encontrado, mostrando um alerta bem visível quando for "mandado em
   aberto encontrado". */
function abrirConsultaBNMP(nome){
  window.open('https://portalbnmp.cnj.jus.br/#/pesquisa-peca', '_blank');
}
function atualizarAlertaBNMP(envolvidoId){
  const e = envolvidos.find(x=>x.id===envolvidoId);
  const box = document.getElementById('alerta_bnmp_'+envolvidoId);
  if(!e || !box) return;
  if(e.bnmpResultado==='procurado'){
    box.innerHTML = `<div class="antecedente-alert bnmp-alert">🚨 <strong>Esta pessoa é procurada pela Justiça</strong> — consta mandado em aberto no BNMP, conforme informado nesta consulta. Acione imediatamente o encarregado/apoio conforme o protocolo da corporação.</div>`;
  } else {
    box.innerHTML = '';
  }
}
function refreshTodosAlertasBNMP(){
  if(!Array.isArray(envolvidos)) return;
  envolvidos.forEach(e=> atualizarAlertaBNMP(e.id));
}

/* ================= Autosalvamento de rascunhos =================
   Além do salvamento definitivo (botão "Registrar"/"Salvar alterações"), o
   app agora mantém uma cópia automática (rascunho, só neste aparelho) de tudo
   o que está sendo digitado em B.O., A.O., Relatório Diário, Vistoria e Ronda
   — para o caso de a pessoa sair da aba sem querer, o app fechar, ou faltar
   internet antes de conseguir apertar o botão de salvar. Esse rascunho é
   atualizado periodicamente e também no instante em que a pessoa troca de
   aba ou sai do app. Ao reabrir o mesmo tipo de formulário nesta guarnição,
   se houver um rascunho pendente, o app oferece para restaurá-lo. Quando o
   registro é realmente salvo (pelo botão), o rascunho correspondente é
   apagado — ele nunca substitui o salvamento oficial, é só uma rede de
   segurança para não perder o que foi digitado. */
const DRAFT_FORM_VIEWS = { bo_form:'bo', ao_form:'ao', rel_form:'rel', vist_form:'vist', ronda_form:'ronda' };
let suprimirProximoRascunho = false;
let draftAutoSaveTimer = null;

function draftKeyFor(type, unit){ return 'gcm_draft_'+type+'_'+unit; }

function coletarCamposFormAtual(){
  const campos = {};
  document.querySelectorAll('#app [id]').forEach(el=>{
    if(!el.id) return;
    if(el.readOnly) return; // campo travado (ex: "Equipe") vem sempre preenchido sozinho — não é digitação do usuário, então não deve contar como rascunho em andamento
    if(el.tagName==='INPUT' || el.tagName==='TEXTAREA' || el.tagName==='SELECT'){
      campos[el.id] = (el.type==='checkbox'||el.type==='radio') ? el.checked : el.value;
    }
  });
  return campos;
}

function coletarEstadoFormAtual(type){
  const estado = {
    campos: coletarCamposFormAtual(),
    envolvidos: Array.isArray(envolvidos) ? envolvidos.map(e=>({...e})) : [],
    envolvidoAssinaturas: { ...envolvidoAssinaturas },
    providenciaState: providenciaState ? {...providenciaState} : {},
    salvoEm: new Date().toISOString()
  };
  if(type==='rel') estado.relAssinaturas = { ...relAssinaturas };
  return estado;
}
function rascunhoTemProgresso(estado){
  // Campos que o próprio app preenche sozinho com um valor padrão (ex: "rel_data" já
  // nasce com a data de hoje) não contam como digitação do usuário — do contrário, o
  // aviso de "rascunho não salvo" apareceria mesmo quando a pessoa não digitou nada,
  // só porque o formulário tinha um valor padrão. O campo "Equipe" já é ignorado à
  // parte por ser readOnly (ver coletarCamposFormAtual); esta é a mesma ideia aplicada
  // aos campos de data que vêm pré-preenchidos com hoje.
  const CAMPOS_PADRAO_IGNORADOS = ['rel_data'];
  const campos = estado.campos || {};
  const algumCampoPreenchido = Object.entries(campos).some(([id,val])=>{
    if(CAMPOS_PADRAO_IGNORADOS.includes(id)) return false;
    if(typeof val === 'boolean') return val;
    return val!=null && String(val).trim()!=='';
  });
  const temEnvolvidos = (estado.envolvidos||[]).length > 0;
  const temProvidencia = !!(estado.providenciaState && Object.keys(estado.providenciaState).length);
  const temAssinaturaRel = !!(estado.relAssinaturas && Object.keys(estado.relAssinaturas).length);
  return algumCampoPreenchido || temEnvolvidos || temProvidencia || temAssinaturaRel;
}
function salvarRascunhoAtual(){
  if(suprimirProximoRascunho){ suprimirProximoRascunho = false; return; }
  const type = DRAFT_FORM_VIEWS[currentView];
  if(!type || type==='ronda') return; // ronda tem seu próprio sistema de rascunho dedicado, mais abaixo
  if(editingType && editingId) return; // editando um registro já salvo — não mexe no rascunho automático de formulário novo
  try{
    const estado = coletarEstadoFormAtual(type);
    if(rascunhoTemProgresso(estado)) localStorage.setItem(draftKeyFor(type, currentUnit), JSON.stringify(estado));
    else descartarRascunho(type, currentUnit);
  }catch(e){ /* localStorage indisponível ou cheio — não interrompe o uso do app */ }
}
function lerRascunho(type, unit){
  try{ const raw = localStorage.getItem(draftKeyFor(type, unit)); return raw ? JSON.parse(raw) : null; }
  catch(e){ return null; }
}
function descartarRascunho(type, unit){
  try{ localStorage.removeItem(draftKeyFor(type, unit)); }catch(e){}
}
function restaurarRascunho(type){
  const d = lerRascunho(type, currentUnit);
  if(!d) return;
  envolvidos = Array.isArray(d.envolvidos) ? d.envolvidos : [];
  envolvidoAssinaturas = d.envolvidoAssinaturas ? { ...d.envolvidoAssinaturas } : {};
  providenciaState = d.providenciaState || {};
  if(type==='rel') relAssinaturas = d.relAssinaturas ? { ...d.relAssinaturas } : {};
  suprimirProximoRascunho = true; // o render abaixo não deve recriar o rascunho que estamos restaurando
  render();
  setTimeout(()=>{
    Object.entries(d.campos||{}).forEach(([id,val])=>{
      const el = document.getElementById(id);
      if(!el) return;
      if(el.type==='checkbox' || el.type==='radio') el.checked = !!val;
      else el.value = val;
    });
    refreshTodosAlertasAntecedentes();
    refreshTodosAlertasBNMP();
  }, 0);
  descartarRascunho(type, currentUnit);
  showToast('Rascunho restaurado — continue de onde parou.');
}
function mostrarPromptRascunho(type){
  if(type==='ronda') return; // ronda usa fluxo próprio (abrirAbaRonda / continuarRondaEmAndamento)
  const d = lerRascunho(type, currentUnit);
  if(!d) return;
  const nomes = { bo:'B.O.', ao:'A.O.', rel:'Relatório Diário', vist:'Vistoria de Vtr' };
  const nome = nomes[type] || type;
  setTimeout(()=>{
    if(confirm('Existe um rascunho não salvo de '+nome+' nesta guarnição — dados digitados que não chegaram a ser registrados. Deseja continuar de onde parou?')){
      restaurarRascunho(type);
    } else {
      descartarRascunho(type, currentUnit);
    }
  }, 60);
}
function iniciarAutoSaveRascunho(){
  document.addEventListener('input', function(e){
    const type = DRAFT_FORM_VIEWS[currentView];
    if(!type || type==='ronda') return;
    if(!e.target.closest || !e.target.closest('#app')) return;
    clearTimeout(draftAutoSaveTimer);
    draftAutoSaveTimer = setTimeout(salvarRascunhoAtual, 700);
  });
  document.addEventListener('change', function(e){
    const type = DRAFT_FORM_VIEWS[currentView];
    if(!type || type==='ronda') return;
    if(!e.target.closest || !e.target.closest('#app')) return;
    salvarRascunhoAtual();
  });
  document.addEventListener('visibilitychange', function(){
    if(document.visibilityState==='hidden') salvarRascunhoAtual();
  });
  window.addEventListener('pagehide', salvarRascunhoAtual);
  window.addEventListener('beforeunload', salvarRascunhoAtual);
  setInterval(function(){
    const type = DRAFT_FORM_VIEWS[currentView];
    if(type && type!=='ronda') salvarRascunhoAtual();
  }, 15000);
}

/* ---- Aba própria: "🔎 Consulta de Pessoas" ---- */
let antecedentesBusca = { nome:'', nascimento:'', documento:'' };
function renderAntecedentesTab(){
  const app = document.getElementById('app');
  const b = antecedentesBusca;
  const temFiltro = !!(b.nome || b.nascimento || b.documento);
  const resultados = temFiltro ? buscarAntecedentes({nome:b.nome, nascimento:b.nascimento, documento:b.documento})
    .sort((a,z)=> new Date(z.data||0) - new Date(a.data||0)) : [];
  app.innerHTML = `
    <div class="card">
      <div class="section">
        <div class="section-head"><span class="section-num">🔎</span><h2>Consulta de Pessoas</h2></div>
        <div class="section-hint">Busque por nome, data de nascimento e/ou documento (RG ou CPF) para saber se essa pessoa já foi qualificada em algum B.O. ou A.O. — de qualquer plantão, das duas guarnições (VTR Principal e VTR Auxiliar) — e por qual motivo.</div>
        ${!pessoasHistoricoPronto ? `<div class="antecedente-checking">⏳ Carregando histórico das duas guarnições…</div>` : ''}
        <div class="grid grid-3" style="margin-top:10px;">
          <div class="field"><label>Nome</label>
            <input type="text" id="ant_nome" placeholder="Nome completo ou parte dele" value="${esc(b.nome)}" oninput="atualizarBuscaAntecedentes()"></div>
          <div class="field"><label>Data de nascimento</label>
            <input type="text" inputmode="numeric" pattern="[0-9]{2}/[0-9]{2}/[0-9]{4}" maxlength="10" placeholder="DD/MM/AAAA" class="date-input" id="ant_nascimento" value="${esc(b.nascimento)}" oninput="atualizarBuscaAntecedentes()"></div>
          <div class="field"><label>RG ou CPF</label>
            <input type="text" id="ant_documento" placeholder="Só números" value="${esc(b.documento)}" oninput="atualizarBuscaAntecedentes()"></div>
        </div>
      </div>
    </div>
    <div class="card">
      ${!temFiltro ? `
        <div class="empty-state">
          <div class="icon">🔎</div>
          <div>Informe nome, data de nascimento ou documento acima para consultar o histórico.</div>
        </div>
      ` : resultados.length===0 ? `
        <div class="empty-state">
          <div class="icon">✅</div>
          <div>Nenhum registro anterior encontrado para essa busca.</div>
        </div>
      ` : `
        <div class="edit-note" style="margin-bottom:12px;">${resultados.length} registro${resultados.length>1?'s':''} encontrado${resultados.length>1?'s':''}.</div>
        ${resultados.map(r=>`
          <div class="antecedente-result-card" onclick="abrirDetalheAntecedente('${r.unitKey}','${r.recordTipo}','${r.recordId}')" title="Toque para ver o registro completo">
            <div class="antecedente-result-head">
              <div class="antecedente-result-nome">${esc(r.nome||'(nome não informado)')}</div>
              <div>${formatDateBR(r.data)}</div>
            </div>
            <div class="antecedente-result-motivo"><strong>Motivo:</strong> ${esc(r.motivo)}</div>
            ${r.endereco ? `<div class="antecedente-result-motivo">${esc(r.endereco)}${r.bairro? ' — '+esc(r.bairro):''}</div>` : ''}
            <div class="antecedente-result-tags">
              <span class="antecedente-tag">${esc(r.origem)}</span>
              <span class="antecedente-tag">Qualificado(a) como: ${esc(r.papel||'—')}</span>
              <span class="antecedente-tag">${esc(r.unidade)}</span>
              ${r.protocolo? `<span class="antecedente-tag">${esc(r.protocolo)}</span>` : ''}
              ${r.nascimento? `<span class="antecedente-tag">Nasc.: ${formatDateBR(r.nascimento)}</span>` : ''}
            </div>
            <div class="antecedente-item-link">🔎 Toque para ver o registro completo</div>
          </div>
        `).join('')}
      `}
    </div>
  `;
}
function atualizarBuscaAntecedentes(){
  // IMPORTANTE: captura o campo focado e a posição do cursor ANTES de redesenhar
  // a tela — o redesenho troca o <input> por um novo elemento, então checar
  // "document.activeElement" depois (como era feito antes) já não encontra
  // mais nada, e é por isso que o campo perdia o foco a cada letra digitada.
  const ativoAntes = document.activeElement;
  const idAtivo = (ativoAntes && ['ant_nome','ant_nascimento','ant_documento'].includes(ativoAntes.id)) ? ativoAntes.id : null;
  const selStart = idAtivo ? ativoAntes.selectionStart : null;
  const selEnd = idAtivo ? ativoAntes.selectionEnd : null;

  antecedentesBusca = {
    nome: document.getElementById('ant_nome')?.value || '',
    nascimento: document.getElementById('ant_nascimento')?.value || '',
    documento: document.getElementById('ant_documento')?.value || ''
  };
  renderAntecedentesTab();
  // devolve o foco e a posição do cursor para o campo em que a pessoa estava digitando
  if(idAtivo){
    const el = document.getElementById(idAtivo);
    if(el){
      el.focus();
      try{ el.setSelectionRange(selStart, selEnd); }catch(e){ /* alguns tipos de input não suportam seleção */ }
    }
  }
}

/* ================= View switching ================= */
function startNewForm(type){
  salvarRascunhoAtual(); // guarda o que estava sendo digitado na aba que está sendo deixada
  editingType = null;
  editingId = null;
  formPrefill = null;
  quickPrefillType = null;
  quickPrefillData = null;
  envolvidos = []; envolvidoAssinaturas = {};
  envolvidoSeq = 0;
  providenciaState = {};
  anexosState[type] = [];
  croquiState[type] = [];
  relAssinaturas = {};
  if(type==='ronda'){
    rondaRegioesAtivas = new Set();
    rondaExtraItens = []; rondaExtraSeq = 0; rondaAssinaturas = {};
    rondaContinuandoDeRascunho = false;
    descartarRascunhoRondaSilencioso(currentUnit); // começar uma ronda nova descarta qualquer rascunho automático anterior
  }
  suprimirProximoRascunho = true; // o setView abaixo não deve sobrescrever o rascunho que acabamos de guardar
  setView(type+'_form');
  mostrarPromptRascunho(type);
}

function setView(view){
  salvarRascunhoAtual(); // guarda automaticamente o que estava sendo digitado antes de trocar de aba
  if(currentView==='ronda_form' && view!=='ronda_form' && !rondaSubmetendo){
    if(rondaIgnorarProximoSalvamento) rondaIgnorarProximoSalvamento = false;
    else salvarRascunhoRondaSilencioso();
  }
  if(isListening && recognition){ recognition.stop(); }
  currentView = view;
  const activeTab = {ao_form:'tab_ao', bo_form:'tab_bo', equipe:'tab_equipe', rel_form:'tab_rel', vist_form:'tab_vist', ronda_form:'tab_ronda', fechamento:'tab_fechamento', arquivos:'tab_arquivos', arquivo_detail:'tab_arquivos', antecedentes:'tab_antecedentes', list:'tab_list', detail:'tab_list'}[view];
  ['tab_ao','tab_bo','tab_equipe','tab_rel','tab_vist','tab_ronda','tab_fechamento','tab_arquivos','tab_antecedentes','tab_list'].forEach(id=>{
    const el = document.getElementById(id);
    if(el) el.classList.toggle('active', id===activeTab);
  });
  render();
}

function render(){
  try{
    if(currentView==='bo_form') renderForm();
    else if(currentView==='ao_form') renderAOForm();
    else if(currentView==='rel_form') renderRelForm();
    else if(currentView==='vist_form') renderVistForm();
    else if(currentView==='ronda_form') renderRondaForm();
    else if(currentView==='fechamento') renderFechamentoTab();
    else if(currentView==='arquivos') renderArquivosTab();
    else if(currentView==='arquivo_detail') renderArquivoDetail();
    else if(currentView==='equipe') renderEquipeTab();
    else if(currentView==='antecedentes') renderAntecedentesTab();
    else if(currentView==='list') renderList();
    else if(currentView==='detail') renderDetail();
    refreshTodosAlertasAntecedentes();
    refreshTodosAlertasBNMP();
  }catch(e){
    console.error('Erro ao renderizar:', e);
    document.getElementById('app').innerHTML = `
      <div class="card"><div class="empty-state">
        ⚠️ Ocorreu um erro ao carregar esta tela.<br><br>
        <button class="btn-secondary" onclick="setView('list')">← Voltar à lista</button>
      </div></div>
    `;
  }
}

/* ================= Equipe ================= */
function renderEquipeTab(){
  const app = document.getElementById('app');
  app.innerHTML = `
    <div class="card">
      <div class="section">
        <div class="section-head"><span class="section-num">EQ</span><h2>Equipe em serviço</h2></div>
        <div class="section-hint">A equipe é definida automaticamente pelo login usado no aparelho — ela é preenchida sozinha em todos os novos registros de A.O., B.O., Relatório Diário e Vistoria de Vtr, e não pode ser trocada manualmente aqui (isso evita que um registro fique salvo com a equipe errada).</div>
        <div class="team-grid">
          ${EQUIPES.map(eq=>`
            <div class="team-btn ${equipeAtual===eq?'active':''}" style="cursor:default;">
              <span class="team-letter">${eq[0]}</span>
              <span>${eq}</span>
            </div>
          `).join('')}
        </div>
        ${equipeAtual
          ? `<div class="edit-note" style="margin-top:16px;">Este login está configurado para a equipe: <strong>${equipeAtual}</strong></div>`
          : `<div class="edit-note" style="margin-top:16px;color:var(--crimson);">Este login ainda não tem uma equipe configurada. Peça ao administrador para adicioná-lo em <strong>team_logins</strong> no Firebase.</div>`}
      </div>
    </div>
  `;
}

/* ================= FORM ================= */
function esc(s){
  return (s||'').toString()
    .replace(/&/g,'&amp;')
    .replace(/</g,'&lt;')
    .replace(/>/g,'&gt;')
    .replace(/"/g,'&quot;')
    .replace(/'/g,'&#39;');
}

function renderForm(){
  const app = document.getElementById('app');
  const fp = formPrefill || {};
  const sel = (val, opt) => val === opt ? 'selected' : '';

  app.innerHTML = `
  <div class="card">
    ${editingType==='bo' && editingId ? `
      <div class="edit-banner">
        <span>${fp.situacaoBO==='Aberta'
          ? `🔄 Este B.O. (<strong>${fp.protocolo}</strong>) ainda está em andamento — continue preenchendo e, quando finalizar, toque em "Encerrar B.O.".`
          : `✏️ Editando ocorrência <strong>${fp.protocolo}</strong> — as alterações serão salvas no mesmo registro, mantendo o protocolo original.`}</span>
        <button onclick="cancelEdit()">Cancelar edição</button>
      </div>
    ` : ''}
    <div class="section">
      <div class="section-head"><span class="section-num">B.O.</span><h2>Vínculo com Atendimento de Ocorrência (A.O.)</h2></div>
      <div class="section-hint">Se este boletim tiver origem em um Atendimento de Ocorrência já registrado, informe o número do A.O. e, se o plantão tiver mais de um atendimento, o número do atendimento específico — depois busque para importar os dados automaticamente.</div>
      <div class="buscar-row">
        <div class="field"><label>Número do A.O.</label><input type="text" id="f_numeroAO" placeholder="Ex: AO-GCM-MTO-2026-0001" value="${esc(fp.numeroAO)}" onchange="buscarAO(true)"></div>
        <div class="field"><label>Nº do atendimento (opcional)</label><input type="text" id="f_numeroAtendimento" placeholder="Ex: 01" value="${esc(fp.numeroAtendimento)}" onchange="buscarAO(true)"></div>
      </div>
      <div class="buscar-row" style="margin-top:14px;">
        <div class="field"><label>Número do A.O. (CECOM)</label><input type="text" id="f_numeroAOCecom" placeholder="Preenchido ao buscar o A.O." value="${esc(fp.numeroAOCecom)}"></div>
        <div class="field"><label>Talão da viatura</label><input type="text" id="f_talao" placeholder="Ex: 001234" value="${esc(fp.talao)}"></div>
        <button type="button" class="btn-buscar" onclick="buscarAO()">🔎 Buscar dados do A.O.</button>
      </div>
      <div class="section-hint" style="margin-top:6px;">O talão é preenchido automaticamente ao buscar o A.O. vinculado, mas também pode ser digitado manualmente.</div>
    </div>

    <div class="section">
      <div class="section-head"><span class="section-num">01</span><h2>Dados da guarnição</h2></div>
      <div class="section-hint">Identificação da equipe e forma como a ocorrência chegou ao conhecimento da guarnição.</div>
      <div class="grid grid-2">
        <div class="field"><label>Número do B.O. (CECOM)</label><input type="text" id="f_numeroBOCecom" placeholder="Nº passado pelo CECOM" value="${esc(fp.numeroBOCecom)}"></div>
        <div class="field"></div>
      </div>
      <div class="grid grid-4" style="margin-top:14px;">
        <div class="field"><label>Data</label><input type="date" id="f_data" value="${esc(fp.data)}"></div>
        <div class="field"><label>Hora de início</label><input type="text" inputmode="numeric" pattern="[0-9]{2}:[0-9]{2}" maxlength="5" placeholder="HH:MM" class="time-input" id="f_horaInicio" value="${esc(fp.horaInicio)}"></div>
        <div class="field"><label>Hora de término</label><input type="text" inputmode="numeric" pattern="[0-9]{2}:[0-9]{2}" maxlength="5" placeholder="HH:MM" class="time-input" id="f_horaFim" value="${esc(fp.horaFim)}"></div>
        ${equipeLockedField('f_equipe', fp.equipe || equipeAtual)}
      </div>
      <div class="grid grid-2" style="margin-top:14px;">
        <div class="field"><label>Viatura (VTR)</label>
          <select id="f_viatura">
            <option value="" ${!fp.viatura?'selected':''}>—</option>
            ${VTRS.map(v=>`<option ${sel(v, fp.viatura)}>${v}</option>`).join('')}
          </select>
        </div>
        <div class="field"><label>Origem da comunicação</label>
          <select id="f_origem">
            <option value="" ${!fp.origem?'selected':''}>—</option>
            ${ORIGENS.map(o=>`<option ${sel(o,fp.origem)}>${o}</option>`).join('')}
          </select>
        </div>
      </div>
      <div class="grid grid-3" style="margin-top:14px;">
        ${fld('f_motorista','Nome do motorista', fp.motorista)}
        ${fld('f_encarregado','Nome do encarregado', fp.encarregado)}
        ${fld('f_auxiliar','Nome do auxiliar', fp.auxiliar)}
      </div>
      <div class="grid grid-2" style="margin-top:14px;">
        <div class="field"><label>GCMs de serviço (nome / matrícula)</label><input type="text" id="f_gcms" placeholder="Ex: GCM Silva (mat. 1234), GCM Souza (mat. 5678)" value="${esc(fp.gcms)}"></div>
        <div class="field"></div>
      </div>
      <div class="grid grid-2" style="margin-top:14px;">
        <div class="field"><label>Nome do solicitante / comunicante</label><input type="text" id="f_solicitante" value="${esc(fp.solicitante)}"></div>
        <div class="field"><label>Telefone para contato</label><input type="tel" id="f_solicitanteTel" placeholder="(16) 9XXXX-XXXX" value="${esc(fp.solicitanteTel)}"></div>
      </div>
    </div>

    <div class="section">
      <div class="section-head"><span class="section-num">02</span><h2>Local da ocorrência</h2></div>
      <div class="grid grid-3">
        <div class="field" style="grid-column:span 2;"><label>Endereço (rua, número)</label><input type="text" id="f_endereco" value="${esc(fp.endereco)}"></div>
        <div class="field"><label>Bairro</label><input type="text" id="f_bairro" value="${esc(fp.bairro)}"></div>
      </div>
      <div class="grid grid-2" style="margin-top:14px;">
        <div class="field"><label>Complemento / ponto de referência</label><input type="text" id="f_complemento" placeholder="Ex: em frente à EMEF, próximo à praça..." value="${esc(fp.complemento)}"></div>
        <div class="field"><label>Ponto notável (opcional)</label><input type="text" id="f_ponto" placeholder="Escola, praça, prédio público, comércio..." value="${esc(fp.ponto)}"></div>
      </div>
    </div>

    <div class="section">
      <div class="section-head"><span class="section-num">03</span><h2>Natureza da ocorrência</h2></div>
      <div class="grid grid-2">
        <div class="field"><label>Categoria</label>
          <select id="f_natureza" onchange="preencherCodigoNatureza('f_natureza','f_codigo')">
            <option value="" ${!fp.natureza?'selected':''}>—</option>
            ${NATUREZAS.map(n=>`<option ${sel(n,fp.natureza)}>${n}</option>`).join('')}
          </select>
        </div>
        <div class="field"><label>Código</label><input type="text" id="f_codigo" placeholder="Preenchido automaticamente" value="${esc(fp.codigo)}"></div>
      </div>
      <div class="grid grid-1" style="margin-top:14px;">
        ${selCatalogoCodigos('f_codigoGeral', fp.codigoGeral)}
      </div>
      <div class="field" style="margin-top:14px;"><label>Descrição complementar da natureza</label><input type="text" id="f_naturezaDesc" placeholder="Detalhe breve, se necessário" value="${esc(fp.naturezaDesc)}"></div>
    </div>

    <div class="section">
      <div class="section-head"><span class="section-num">04</span><h2>Qualificação dos envolvidos</h2></div>
      <div class="section-hint">Adicione todas as pessoas relacionadas à ocorrência: comunicante, vítima(s), autor(es)/suspeito(s), testemunha(s) ou conduzido(s).</div>
      <div id="envolvidosList">${renderEnvolvidosHTML()}</div>
      <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:6px;">
        <button class="add-btn ghost" onclick="addEnvolvido('Comunicante')">+ Comunicante</button>
        <button class="add-btn ghost" onclick="addEnvolvido('Vítima')">+ Vítima</button>
        <button class="add-btn ghost" onclick="addEnvolvido('Indiciado')">+ Indiciado</button>
        <button class="add-btn ghost" onclick="addEnvolvido('Condutor')">+ Condutor</button>
        <button class="add-btn ghost" onclick="addEnvolvido('Testemunha')">+ Testemunha</button>
      </div>
    </div>

    <div class="section">
      <div class="section-head"><span class="section-num">05</span><h2>Histórico da ocorrência</h2></div>
      <div class="section-hint">Relato circunstanciado dos fatos, em ordem cronológica, com linguagem clara, objetiva e impessoal.</div>
      <div class="field-label-row">
        <label style="margin:0;">Relato</label>
        <button type="button" class="mic-btn" id="micBtn" onclick="toggleVoiceInput('f_historico','micBtn')">
          <span class="mic-dot"></span><span class="mic-label">Ditar por voz</span>
        </button>
      </div>
      <textarea id="f_historico" placeholder="Ex: Em patrulhamento de rotina pela Rua..., a guarnição foi acionada via rádio pela Central para atender...">${esc(fp.historico)}</textarea>
      <div class="voice-hint">Toque em "Ditar por voz", fale o relato com clareza e toque novamente para parar. Revise o texto antes de registrar — funciona melhor no Chrome.</div>
    </div>

    <div class="section">
      <div class="section-head"><span class="section-num">06</span><h2>Providências e encaminhamentos</h2></div>
      <div class="checkrow" id="providenciasRow">
        ${PROVIDENCIAS.map((p,i)=>`
          <label class="chip" id="chip_${i}">
            <input type="checkbox" onchange="toggleChip(${i})"> ${p}
          </label>`).join('')}
      </div>
      <div class="grid grid-2" style="margin-top:16px;">
        <div class="field"><label>Material apreendido (descrição)</label><input type="text" id="f_material" placeholder="Se não houver, deixe em branco" value="${esc(fp.material)}"></div>
        <div class="field"><label>Entregue a / encaminhado para</label><input type="text" id="f_entregue" placeholder="Ex: Delegacia Seccional de Matão" value="${esc(fp.entregue)}"></div>
      </div>
    </div>

    <div class="section">
      <div class="section-head"><span class="section-num">07</span><h2>Croqui do veículo</h2></div>
      <div class="section-hint">Se a ocorrência envolver viatura, envie uma foto e marque o local da avaria.</div>
      <div class="grid grid-1">${renderCroquiField('bo')}</div>
    </div>

    <div class="section">
      <div class="section-head"><span class="section-num">08</span><h2>Anexos</h2></div>
      <div class="grid grid-1">${renderAnexosField('bo')}</div>
    </div>

    <div class="section">
      <div class="section-head"><span class="section-num">09</span><h2>Responsável pelo registro</h2></div>
      <div class="grid grid-3">
        <div class="field"><label>Nome do GCM responsável</label><input type="text" id="f_respNome" value="${esc(fp.respNome)}"></div>
        <div class="field"><label>Matrícula</label><input type="text" id="f_respMat" value="${esc(fp.respMat)}"></div>
        <div class="field"><label>Graduação / posto</label>
          <select id="f_respGrad">
            <option value="" ${!fp.respGrad?'selected':''}>—</option>
            ${GRADUACOES.map(g=>`<option ${g===fp.respGrad?'selected':''}>${g}</option>`).join('')}
          </select>
        </div>
      </div>
      ${editingType==='bo' && editingId ? `<div class="edit-note">Ao salvar, este registro será marcado como editado, com data/hora da correção — o histórico do boletim original é preservado no protocolo.</div>` : ''}
    </div>


    ${renderRelAssinaturasSection()}

    <div class="form-actions">
      <button class="btn-text" onclick="handleClear('bo')">${editingType==='bo'&&editingId? 'Cancelar edição' : 'Limpar formulário'}</button>
      ${(editingType==='bo' && editingId && fp.situacaoBO!=='Aberta') ? `
        <button class="btn-primary" onclick="submitOccurrence(true)">Salvar alterações</button>
      ` : `
        <button class="btn-secondary" onclick="submitOccurrence(false)">💾 Salvar e continuar depois</button>
        <button class="btn-primary" onclick="submitOccurrence(true)">🏁 Encerrar B.O.</button>
      `}
    </div>
  </div>
  ${envSigModalHTML()}
  `;
  restoreProvidenciaChips();
  setupRelSigCanvas();
  setupEnvSigCanvas();
  drawAllCroquiCanvases('bo');
}

function envSigModalHTML(){
  return `
  <div class="sig-modal-overlay" id="envSigModalOverlay" style="display:none;">
    <div class="sig-modal">
      <div class="sig-modal-head">
        <strong id="envSigModalTitle">Assinatura</strong>
        <span style="font-size:12px;color:var(--text-soft);">Assine com o dedo ou o mouse</span>
      </div>
      <canvas id="envSigCanvas" width="520" height="220"></canvas>
      <div class="sig-modal-actions">
        <button type="button" class="btn-text" onclick="fecharModalAssinaturaEnvolvido()">Cancelar</button>
        <button type="button" class="btn-secondary" onclick="limparCanvasAssinaturaEnvolvido()">Limpar</button>
        <button type="button" class="btn-primary" onclick="salvarAssinaturaEnvolvido()">Salvar assinatura</button>
      </div>
    </div>
  </div>
  `;
}

function renderEnvolvidosHTML(){
  if(envolvidos.length===0){
    return `<div style="font-size:13px;color:var(--text-soft);padding:14px 0;">Nenhum envolvido adicionado ainda. Use os botões abaixo para incluir pessoas na ocorrência.</div>`;
  }
  return envolvidos.map(e => renderEnvolvidoCardHTML(e)).join('');
}

function renderEnvolvidoCardHTML(e){
  return `
    <div class="envolvido-card" id="envolvido_card_${e.id}">
      <div class="envolvido-head">
        <span class="role-badge role-${e.tipo.replace('/','\\/')}">${e.tipo}</span>
        <button class="remove-btn" onclick="removeEnvolvido(${e.id})">Remover</button>
      </div>
      <div class="grid grid-4">
        <div class="field" style="grid-column:span 2;"><label>Nome completo</label>
          <input type="text" value="${esc(e.nome)}" onchange="updateEnvolvido(${e.id},'nome',this.value); checarAntecedente(${e.id})"></div>
        <div class="field"><label>Data de nascimento</label>
          <input type="text" inputmode="numeric" pattern="[0-9]{2}/[0-9]{2}/[0-9]{4}" maxlength="10" placeholder="DD/MM/AAAA" class="date-input" value="${esc(toBRDateInput(e.nascimento))}" onchange="updateEnvolvido(${e.id},'nascimento',this.value); checarAntecedente(${e.id})"></div>
        <div class="field"><label>Sexo</label>
          <select onchange="updateEnvolvido(${e.id},'sexo',this.value)">
            <option value="" ${!e.sexo?'selected':''}>Selecione</option>
            <option value="Masculino" ${e.sexo==='Masculino'?'selected':''}>Masculino</option>
            <option value="Feminino" ${e.sexo==='Feminino'?'selected':''}>Feminino</option>
            <option value="Não informado" ${e.sexo==='Não informado'?'selected':''}>Não informado</option>
          </select>
        </div>
      </div>
      <div class="grid grid-1" style="margin-top:12px;">
        <div class="field"><label>Nome social (se houver)</label>
          <input type="text" placeholder="Preencha se a pessoa se identificar por um nome social" value="${esc(e.nomeSocial)}" onchange="updateEnvolvido(${e.id},'nomeSocial',this.value)"></div>
      </div>
      <div class="grid grid-3" style="margin-top:12px;">
        <div class="field"><label>RG</label><input type="text" value="${esc(e.rg)}" onchange="updateEnvolvido(${e.id},'rg',this.value); checarAntecedente(${e.id})"></div>
        <div class="field"><label>CPF</label><input type="text" value="${esc(e.cpf)}" onchange="updateEnvolvido(${e.id},'cpf',this.value); checarAntecedente(${e.id})"></div>
        <div class="field"><label>Telefone</label><input type="tel" value="${esc(e.telefone)}" onchange="updateEnvolvido(${e.id},'telefone',this.value)"></div>
      </div>
      <div class="grid grid-3" id="alerta_antecedente_${e.id}"></div>
      <div class="bnmp-check">
        <div class="bnmp-check-row">
          <button type="button" class="btn-secondary" style="font-size:12px;padding:7px 12px;" onclick="abrirConsultaBNMP('${esc(e.nome)}')">🔗 Consultar no BNMP (mandados de prisão)</button>
          <div class="field" style="margin:0;flex:1;min-width:200px;">
            <select onchange="updateEnvolvido(${e.id},'bnmpResultado',this.value); atualizarAlertaBNMP(${e.id})">
              <option value="" ${!e.bnmpResultado?'selected':''}>Resultado da consulta ao BNMP: não verificado</option>
              <option value="nada_consta" ${e.bnmpResultado==='nada_consta'?'selected':''}>Nada consta</option>
              <option value="procurado" ${e.bnmpResultado==='procurado'?'selected':''}>⚠️ Mandado em aberto encontrado</option>
            </select>
          </div>
        </div>
        <div class="bnmp-check-hint">O BNMP não oferece consulta automática por nome para sistemas de terceiros — o botão abre a consulta pública oficial do CNJ em outra aba; registre aqui o que for encontrado.</div>
        <div id="alerta_bnmp_${e.id}"></div>
      </div>
      <div class="grid grid-2" style="margin-top:12px;">
        <div class="field"><label>Filiação (nome da mãe)</label><input type="text" value="${esc(e.filiacao)}" onchange="updateEnvolvido(${e.id},'filiacao',this.value)"></div>
        <div class="field"><label>Endereço</label><input type="text" value="${esc(e.endereco)}" onchange="updateEnvolvido(${e.id},'endereco',this.value)"></div>
      </div>
      <div class="grid grid-3" style="margin-top:12px;">
        <div class="field"><label>Bairro</label><input type="text" value="${esc(e.bairro)}" onchange="updateEnvolvido(${e.id},'bairro',this.value)"></div>
        <div class="field"><label>Cidade</label><input type="text" value="${esc(e.cidade)}" onchange="updateEnvolvido(${e.id},'cidade',this.value)"></div>
        <div class="field"><label>Cútis (cor da pele)</label>
          <select onchange="updateEnvolvido(${e.id},'cutis',this.value)">
            <option value="" ${!e.cutis?'selected':''}>Selecione</option>
            <option value="Branca" ${e.cutis==='Branca'?'selected':''}>Branca</option>
            <option value="Parda" ${e.cutis==='Parda'?'selected':''}>Parda</option>
            <option value="Preta" ${e.cutis==='Preta'?'selected':''}>Preta</option>
            <option value="Amarela" ${e.cutis==='Amarela'?'selected':''}>Amarela</option>
            <option value="Indígena" ${e.cutis==='Indígena'?'selected':''}>Indígena</option>
          </select>
        </div>
      </div>
      <div class="grid grid-2" style="margin-top:12px;">
        <div class="field"><label>Nacionalidade</label><input type="text" placeholder="Ex: Brasileira" value="${esc(e.nacionalidade)}" onchange="updateEnvolvido(${e.id},'nacionalidade',this.value)"></div>
        <div class="field"><label>Naturalidade</label><input type="text" placeholder="Cidade/UF onde nasceu" value="${esc(e.naturalidade)}" onchange="updateEnvolvido(${e.id},'naturalidade',this.value)"></div>
      </div>
      <div class="grid grid-3" style="margin-top:12px;">
        <div class="field"><label>Profissão</label><input type="text" value="${esc(e.profissao)}" onchange="updateEnvolvido(${e.id},'profissao',this.value)"></div>
        <div class="field"><label>Estado civil</label>
          <select onchange="updateEnvolvido(${e.id},'estadoCivil',this.value)">
            <option value="">Selecione</option>
            <option value="Solteiro(a)" ${e.estadoCivil==='Solteiro(a)'?'selected':''}>Solteiro(a)</option>
            <option value="Casado(a)" ${e.estadoCivil==='Casado(a)'?'selected':''}>Casado(a)</option>
            <option value="Divorciado(a)" ${e.estadoCivil==='Divorciado(a)'?'selected':''}>Divorciado(a)</option>
            <option value="Viúvo(a)" ${e.estadoCivil==='Viúvo(a)'?'selected':''}>Viúvo(a)</option>
            <option value="União estável" ${e.estadoCivil==='União estável'?'selected':''}>União estável</option>
            <option value="Separado(a)" ${e.estadoCivil==='Separado(a)'?'selected':''}>Separado(a)</option>
          </select>
        </div>
        <div class="field"><label>Há lesão aparente?</label>
          <select onchange="updateEnvolvido(${e.id},'lesao',this.value)">
            <option value="nao" ${e.lesao==='nao'?'selected':''}>Não</option>
            <option value="sim" ${e.lesao==='sim'?'selected':''}>Sim</option>
          </select>
        </div>
      </div>
      <div class="field" style="margin-top:12px;"><label>Observações</label><input type="text" value="${esc(e.obs)}" onchange="updateEnvolvido(${e.id},'obs',this.value)"></div>
      ${e.tipo==='Testemunha' ? `
      <div class="field" style="margin-top:12px;">
        <label>Relação com a ocorrência / com os envolvidos</label>
        <input type="text" placeholder="Ex: vizinho, colega de trabalho, transeunte..." value="${esc(e.relacao)}" onchange="updateEnvolvido(${e.id},'relacao',this.value)">
      </div>
      <div class="field" style="margin-top:12px;">
        <div class="field-label-row">
          <label style="margin:0;">O que a testemunha presenciou / relato</label>
          <button type="button" class="mic-btn compact" id="env_relato_mic_${e.id}" onclick="toggleVoiceInput('env_relato_${e.id}','env_relato_mic_${e.id}')" title="Ditar por voz"><span class="mic-dot"></span><span class="mic-label">🎤</span></button>
        </div>
        <textarea id="env_relato_${e.id}" onchange="updateEnvolvido(${e.id},'relato',this.value)">${esc(e.relato)}</textarea>
      </div>
      ` : ''}
      <div class="field" style="margin-top:12px;">
        <label class="check-inline" style="display:flex;align-items:center;gap:8px;font-weight:500;">
          <input type="checkbox" ${e.analfabeto?'checked':''} onchange="toggleAnalfabeto(${e.id}, this.checked)" style="width:auto;">
          Não sabe escrever / é analfabeto (identificar com impressão digital)
        </label>
      </div>
      ${e.analfabeto ? `
      <div class="grid grid-2" style="margin-top:12px;">
        <div class="field"><label>Assinado a rogo por (nome de quem assina em nome do envolvido)</label>
          <input type="text" placeholder="Opcional, se houver" value="${esc(e.assinadoPor)}" onchange="updateEnvolvido(${e.id},'assinadoPor',this.value)"></div>
        <div class="field"><label>Impressão digital (polegar direito)</label>
          <div id="env_digitalwrap_${e.id}">${envDigitalWrapperHTML(e.id)}</div>
        </div>
      </div>
      ` : ''}
      <div class="field" style="margin-top:12px;">
        <label>${e.analfabeto ? 'Assinatura de quem assinou a rogo / testemunha (se houver)' : 'Assinatura do envolvido'}</label>
        <div id="env_sigwrap_${e.id}">${envSigWrapperHTML(e.id)}</div>
      </div>
    </div>
  `;
}

let providenciaState = {};
function toggleChip(i){
  providenciaState[i] = !providenciaState[i];
  document.getElementById('chip_'+i).classList.toggle('checked', providenciaState[i]);
}
function restoreProvidenciaChips(){
  Object.keys(providenciaState).forEach(i=>{
    if(providenciaState[i]){
      const chip = document.getElementById('chip_'+i);
      if(chip){ chip.classList.add('checked'); chip.querySelector('input').checked = true; }
    }
  });
}

function clearForm(){
  envolvidos = []; envolvidoAssinaturas = {};
  providenciaState = {};
  editingType = null;
  editingId = null;
  formPrefill = null;
  anexosState['bo'] = [];
  croquiState['bo'] = [];
  renderForm();
  showToast('Formulário limpo.');
}

async function submitOccurrence(encerrar){
  syncEnvolvidosFromDOM();
  const fp = formPrefill || {};
  const val = id => document.getElementById(id)?.value || '';
  const data = val('f_data');
  const natureza = val('f_natureza');
  const endereco = val('f_endereco');
  const historico = val('f_historico');

  if(!data || !endereco || !historico.trim()){
    showToast('Preencha ao menos data, endereço e histórico da ocorrência.');
    return;
  }

  const providencias = PROVIDENCIAS.filter((p,i)=>providenciaState[i]);

  // Um B.O. já encerrado continua encerrado mesmo que seja reaberto só para corrigir algum
  // dado (ex.: via Registro > Editar) — o botão de "Encerrar" só define o status se o B.O.
  // ainda estiver em andamento. Isso espelha o mesmo comportamento já usado na Ronda Predeterminada.
  const situacaoFinal = (editingType==='bo' && editingId && fp.situacaoBO!=='Aberta') ? (fp.situacaoBO || 'Encerrada') : (encerrar ? 'Encerrada' : 'Aberta');

  const fields = {
    tipo: 'bo',
    data, horaInicio: val('f_horaInicio'), horaFim: val('f_horaFim'),
    equipe: val('f_equipe'), viatura: val('f_viatura'), gcms: val('f_gcms'), origem: val('f_origem'),
    numeroBOCecom: val('f_numeroBOCecom'),
    motorista: val('f_motorista'), encarregado: val('f_encarregado'), auxiliar: val('f_auxiliar'),
    numeroAO: val('f_numeroAO'),
    numeroAtendimento: val('f_numeroAtendimento'),
    numeroAOCecom: val('f_numeroAOCecom'),
    talao: val('f_talao'),
    solicitante: val('f_solicitante'), solicitanteTel: val('f_solicitanteTel'),
    endereco, bairro: val('f_bairro'), complemento: val('f_complemento'), ponto: val('f_ponto'),
    natureza, codigo: val('f_codigo'), codigoGeral: val('f_codigoGeral'), naturezaDesc: val('f_naturezaDesc'),
    envolvidos: JSON.parse(JSON.stringify(envolvidos)),
    historico,
    providencias, material: val('f_material'), entregue: val('f_entregue'),
    respNome: val('f_respNome'), respMat: val('f_respMat'), respGrad: val('f_respGrad'),
    croqui: getCroquiFlattened('bo'),
    anexos: (anexosState['bo']||[]).map(a=>({name:a.name, dataUrl:a.dataUrl})),
    assinaturas: { ...relAssinaturas },
    numeroFechamento: fp.numeroFechamento || '',
    situacaoBO: situacaoFinal
  };

  await saveGeneric('bo', fields);
  envolvidos = []; envolvidoAssinaturas = {};
  providenciaState = {};
  relAssinaturas = {};
  if(situacaoFinal !== 'Encerrada' && detailType==='bo' && detailId){
    // Ainda não encerrou: em vez de ficar na tela de detalhe, volta direto para o formulário
    // deste mesmo B.O., já pronto para continuar preenchendo.
    openEdit(detailId);
    showToast('Progresso salvo — o B.O. continua em andamento. Continue preenchendo e toque em "Encerrar B.O." quando finalizar.');
  }
}

/* ================= LIST ================= */
let listFilter = 'todos';
let somenteMinhaEquipe = true;
const TYPE_LABELS = { ao:'A.O.', bo:'B.O.', rel:'Rel. Diário', vist:'Vistoria Vtr', ronda:'Ronda' };

/* Correção manual, sob demanda: remove a marca "pendente" de registros que
   já foram sincronizados de verdade mas ficaram com o campo pendingSync
   gravado por engano na nuvem (bug de versões anteriores do app). Diferente
   da limpeza automática, esta mostra erro na tela se não conseguir corrigir
   (ex: regra de permissão do Firebase bloqueando), em vez de falhar em silêncio. */
async function corrigirPendenciasNaNuvem(){
  const refsMap = REFS[currentUnit];
  const grupos = [
    {type:'bo', ref: refsMap.bo, list: occurrences},
    {type:'ao', ref: refsMap.ao, list: aos},
    {type:'rel', ref: refsMap.rel, list: relatorios},
    {type:'vist', ref: refsMap.vist, list: vistorias},
    {type:'ronda', ref: refsMap.ronda, list: rondas}
  ];
  let corrigidos = 0, falhas = 0, ultimoErro = null;
  for(const g of grupos){
    for(const item of (g.list||[])){
      // só mexe em quem já está sincronizado de verdade (não está mais na fila local pendente)
      if(item && item.pendingSync === true && !pendingOverlay[g.type][item.id]){
        try{
          await g.ref.child(String(item.id)).update({ pendingSync: null });
          corrigidos++;
        }catch(e){
          console.error('Falha ao corrigir pendência de', g.type, item.id, e);
          falhas++; ultimoErro = e;
        }
      }
    }
  }
  if(corrigidos===0 && falhas===0){
    showToast('Nenhuma pendência travada encontrada — está tudo certo.');
  } else if(falhas>0){
    showToast(`${corrigidos} corrigido(s). ${falhas} não puderam ser corrigidos${ultimoErro?.code==='PERMISSION_DENIED' ? ' (sem permissão no Firebase — fale com o administrador do sistema)' : ' — tente novamente com internet mais estável'}.`);
  } else {
    showToast(`✅ ${corrigidos} registro(s) corrigido(s) — a marca "pendente" foi removida.`);
  }
  render();
}

function setListFilter(val){
  listFilter = val;
  renderList();
}

function toggleMinhaEquipe(checked){
  somenteMinhaEquipe = checked;
  renderList();
}

function renderList(){
  const app = document.getElementById('app');
  const searchVal = (document.getElementById('searchInput')?.value || '').toLowerCase();

  const all = [
    ...TYPES.ao.arr().map(o=>({...o, tipo:'ao'})),
    ...TYPES.bo.arr().map(o=>({...o, tipo:'bo'})),
    ...TYPES.rel.arr().map(o=>({...o, tipo:'rel'})),
    ...TYPES.vist.arr().map(o=>({...o, tipo:'vist'})),
    ...TYPES.ronda.arr().map(o=>({...o, tipo:'ronda'}))
  ].sort(byCreatedDesc);

  const filtered = all.filter(o=>{
    if(somenteMinhaEquipe && equipeAtual && esc(o.equipe) && esc(o.equipe)!==equipeAtual) return false;
    if(listFilter!=='todos' && o.tipo!==listFilter) return false;
    if(!searchVal) return true;
    const hay = [o.protocolo,esc(o.natureza),esc(o.bairro),esc(o.endereco),esc(o.solicitante),esc(o.viatura),esc(o.vtr),esc(o.equipe),esc(o.motorista),esc(o.talao),o.numeroAO,o.numeroCecom,o.numeroAOCecom,esc(o.numeroBOCecom),(o.atendimentos||[]).map(a=>a.numeroCecom).filter(Boolean).join(' ')].filter(Boolean).join(' ').toLowerCase();
    return hay.includes(searchVal);
  });

  const totalCount = all.length;
  const temPendencia = all.some(o => o.pendingSync === true);

  app.innerHTML = `
    <div class="list-toolbar">
      <input type="text" id="searchInput" placeholder="Buscar por protocolo, natureza, bairro, viatura, equipe..." oninput="renderList()">
    </div>
    ${temPendencia ? `
    <div style="margin-bottom:14px;">
      <button class="btn-secondary" onclick="corrigirPendenciasNaNuvem()">☁️ Corrigir pendências travadas</button>
    </div>` : ''}
    <div class="list-filter" style="margin-bottom:14px;flex-wrap:wrap;align-items:center;">
      <select id="filterTipo" onchange="setListFilter(this.value)">
        <option value="todos" ${listFilter==='todos'?'selected':''}>Todos os registros</option>
        <option value="ao" ${listFilter==='ao'?'selected':''}>Atendimento de Ocorrência (A.O.)</option>
        <option value="bo" ${listFilter==='bo'?'selected':''}>Boletim de Ocorrência (B.O.)</option>
        <option value="rel" ${listFilter==='rel'?'selected':''}>Relatório Diário</option>
        <option value="vist" ${listFilter==='vist'?'selected':''}>Vistoria de Vtr</option>
        <option value="ronda" ${listFilter==='ronda'?'selected':''}>Ronda Predeterminada</option>
      </select>
      <label style="display:flex;align-items:center;gap:6px;font-size:13px;color:var(--text-soft);cursor:pointer;">
        <input type="checkbox" ${somenteMinhaEquipe?'checked':''} onchange="toggleMinhaEquipe(this.checked)">
        Mostrar só da minha equipe${equipeAtual? ' ('+equipeAtual+')' : ''}
      </label>
    </div>
    <div class="card">
      ${filtered.length===0 ? `
        <div class="empty-state">
          <div class="icon">🗂️</div>
          <div>${totalCount===0 ? 'Nenhum registro cadastrado ainda.' : 'Nenhum resultado encontrado para essa busca.'}</div>
        </div>
      ` : filtered.map(o=>`
        <div class="occ-row" onclick="openDetail(${o.id}, '${o.tipo}')">
          <div><span class="type-badge type-${o.tipo}">${TYPE_LABELS[o.tipo]}</span><div class="occ-proto" style="margin-top:4px;">${o.protocolo}</div></div>
          <div>
            <div class="occ-nat">${o.tipo==='ronda' ? 'Ronda Predeterminada' : (esc(o.natureza) || esc(o.equipe) || o.resumo && 'Relatório diário' || 'Vistoria de viatura' || '—')}</div>
            <div class="occ-sub">${o.tipo==='ronda' ? ((o.totalMarcados||0)+' de '+(o.totalLocais||0)+' locais visitados') : (esc(o.endereco) || esc(o.viatura) || esc(o.vtr) || '')}${esc(o.bairro)? ' — '+esc(o.bairro):''}</div>
          </div>
          <div class="occ-date">${formatDateBR(o.data)} ${esc(o.horaInicio)? '· '+esc(o.horaInicio): (esc(o.hora)? '· '+esc(o.hora):'')}</div>
          <div class="occ-sub">${o.tipo==='ronda' ? (esc(o.equipe)? 'Equipe: '+esc(o.equipe) : '') : (esc(o.motorista)? 'Mot.: '+esc(o.motorista) : ((o.envolvidos||[]).length + ' envolvido(s)'))}</div>
          <div>
            <div class="status-pill status-${o.status}">${o.status}</div>
            ${o.tipo==='ao' ? `<div class="status-pill status-${o.statusOcorrencia||'Registrada'}" style="margin-top:4px;">${o.statusOcorrencia||'Registrada'}</div>` : ''}
            ${o.tipo==='bo' && o.situacaoBO==='Aberta' ? `<div class="status-pill status-Aberta" style="margin-top:4px;">🔄 Em andamento</div>` : ''}
            ${o.pendingSync ? `<div style="font-size:10px;color:var(--crimson);font-weight:700;margin-top:4px;text-align:center;">☁️ pendente</div>` : ''}
          </div>
        </div>
      `).join('')}
    </div>
  `;
  if(document.getElementById('searchInput')) document.getElementById('searchInput').value = searchVal;
  document.getElementById('searchInput').focus();
  // restore cursor position roughly
  const inp = document.getElementById('searchInput');
  if(inp) { const v=inp.value; inp.value=''; inp.value=v; }
}

function formatDateBR(iso){
  if(!iso) return '';
  if(iso.includes('/')) return iso; // já digitado no formato DD/MM/AAAA
  const [y,m,d] = iso.split('-');
  return `${d}/${m}/${y}`;
}

function toBRDateInput(v){
  // Usado para preencher o campo de digitação (DD/MM/AAAA). Converte registros
  // antigos salvos em ISO (yyyy-mm-dd, vindos do seletor nativo) e mantém como
  // está quando já foi digitado no novo formato.
  if(!v) return '';
  if(v.includes('/')) return v;
  const [y,m,d] = v.split('-');
  if(!y || !m || !d) return v;
  return `${d}/${m}/${y}`;
}

function formatDateTimeBR(iso){
  if(!iso) return '';
  const dt = new Date(iso);
  return dt.toLocaleDateString('pt-BR') + ' às ' + dt.toLocaleTimeString('pt-BR', {hour:'2-digit', minute:'2-digit'});
}

function openDetail(id, type){
  detailId = id;
  detailType = type || 'bo';
  setView('detail');
}

function openEdit(id){
  const o = occurrences.find(x=>x.id===id);
  if(!o) return;
  editingType = 'bo';
  editingId = id;
  formPrefill = o;
  envolvidos = (o.envolvidos || []).map((e,i) => ({...e, id: i+1}));
  envolvidoSeq = envolvidos.length;
  envolvidoAssinaturas = {};
  envolvidos.forEach(e=>{ if(e.assinatura) envolvidoAssinaturas[e.id] = e.assinatura; });
  providenciaState = {};
  PROVIDENCIAS.forEach((p,i)=>{ if((o.providencias||[]).includes(p)) providenciaState[i] = true; });
  anexosState['bo'] = (o.anexos||[]).map((a,i)=>({id: i+1, name: a.name, dataUrl: a.dataUrl}));
  croquiState['bo'] = croquiStateFromRecord(o.croqui);
  setView('bo_form');
}

/* Procura, entre os B.O. já registrados nesta unidade, um que ainda esteja em andamento
   (situacaoBO === 'Aberta'), dentro do prazo normal de edição e da mesma equipe do login
   atual. Retorna o mais recente encontrado, ou null se não houver nenhum. */
function getBOAberto(){
  const candidatos = occurrences.filter(o => o.situacaoBO==='Aberta' && podeMexerNoRegistro(o));
  if(!candidatos.length) return null;
  candidatos.sort((a,b) => (b.criadoTs||0) - (a.criadoTs||0));
  return candidatos[0];
}

/* ---- Aba "B.O." — se houver um B.O. em andamento nesta equipe (já salvo com "Salvar e
   continuar depois"), abre direto para continuar de onde parou; se houver um rascunho local
   não sincronizado, segue o fluxo normal (startNewForm) que oferece para restaurá-lo; senão,
   começa um formulário novo. Mesma lógica já usada na aba Ronda Predeterminada. ---- */
function abrirAbaBO(){
  const draftLocal = lerRascunho('bo', currentUnit);
  if(!draftLocal){
    const aberto = getBOAberto();
    if(aberto){ openEdit(aberto.id); showToast('Continuando o B.O. em andamento — nada foi perdido.'); return; }
  }
  startNewForm('bo');
}

/* ================= Ditado por voz (Web Speech API) ================= */
function toggleVoiceInput(fieldId, btnId){
  const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
  const btn = document.getElementById(btnId);
  const textarea = document.getElementById(fieldId);

  if(!SpeechRecognition){
    showToast('Ditado por voz não é suportado neste navegador. Tente pelo Chrome.');
    return;
  }

  if(isListening){
    vozParadaManual = true;
    if(recognition) recognition.stop();
    return;
  }

  const baseText = textarea.value.trim() ? textarea.value.trim() + ' ' : '';
  vozParadaManual = false;

  recognition = new SpeechRecognition();
  recognition.lang = 'pt-BR';
  // Modo de uma frase por vez: evita por completo o bug do Android que duplicava
  // trechos quando o reconhecimento ficava "contínuo". Toque no microfone para
  // cada frase; ele para sozinho ao final e você toca de novo para continuar.
  recognition.continuous = false;
  recognition.interimResults = true;

  recognition.onstart = () => {
    isListening = true;
    btn.classList.add('recording');
    const label = btn.querySelector('.mic-label');
    if(label) label.textContent = btn.classList.contains('compact') ? '⏹' : 'Gravando…';
  };

  recognition.onresult = (event) => {
    let final = '';
    let interim = '';
    for(let i = 0; i < event.results.length; i++){
      const transcript = event.results[i][0].transcript;
      if(event.results[i].isFinal) final += transcript + ' ';
      else interim += transcript;
    }
    textarea.value = baseText + final + interim;
  };

  recognition.onerror = (event) => {
    if(event.error === 'not-allowed' || event.error === 'permission-denied'){
      showToast('Permissão de microfone negada. Ative o microfone para este site.');
    } else if(event.error !== 'no-speech' && event.error !== 'aborted'){
      showToast('Erro no ditado por voz: ' + event.error);
    }
  };

  recognition.onend = () => {
    isListening = false;
    if(btn){
      btn.classList.remove('recording');
      const label = btn.querySelector('.mic-label');
      if(label) label.textContent = btn.classList.contains('compact') ? '🎤' : 'Ditar por voz';
    }
  };

  recognition.start();
}

/* ================= Helpers de campo (texto + voz) ================= */
function equipeLockedField(id, valorAtual){
  const v = valorAtual || equipeAtual || '';
  return `<div class="field">
    <label>Equipe</label>
    <input type="text" id="${id}" value="${esc(v)}" readonly style="background:#F0F1EE;color:var(--text-soft);cursor:not-allowed;">
    ${!v ? `<div style="font-size:11.5px;color:var(--crimson);margin-top:4px;">Equipe não identificada — fale com o administrador para configurar seu login.</div>` : ''}
  </div>`;
}

function fieldVal2(id){ return document.getElementById(id)?.value || ''; }

/* ================= Número de Fechamento (agrupa A.O., B.O., Relatório, Ronda e Vistoria de um mesmo turno) ================= */
function numeroFechamentoSugerido(){
  try{ return localStorage.getItem('numeroFechamentoAtual') || ''; }catch(e){ return ''; }
}
function salvarNumeroFechamentoAtual(v){
  try{ if(v && v.trim()) localStorage.setItem('numeroFechamentoAtual', v.trim()); }catch(e){}
}
function gerarNumeroFechamento(){
  const d = new Date();
  const dataStr = d.getFullYear() + String(d.getMonth()+1).padStart(2,'0') + String(d.getDate()).padStart(2,'0');
  const eq = (equipeAtual || 'EQ').toUpperCase().slice(0,3);
  const seq = String(Date.now()).slice(-4);
  return `FECH-${eq}-${dataStr}-${seq}`;
}
/* Gera o código de fechamento a partir da equipe e data do próprio plantão
   (usado no encerramento do Relatório Diário), em vez da equipe/data atuais do aparelho. */
function gerarNumeroFechamentoPara(equipe, data){
  const dataStr = (data||'').replace(/-/g,'') || (()=>{ const d=new Date(); return d.getFullYear()+String(d.getMonth()+1).padStart(2,'0')+String(d.getDate()).padStart(2,'0'); })();
  const eq = (equipe || equipeAtual || 'EQ').toUpperCase().slice(0,3);
  const seq = String(Date.now()).slice(-4);
  return `FECH-${eq}-${dataStr}-${seq}`;
}
function renderFechamentoField(id, value){
  const v = value || numeroFechamentoSugerido();
  return `
    <div class="field" style="margin-top:14px;">
      <div class="field-label-row"><label style="margin:0;">Número de encerramento do plantão</label></div>
      <div style="display:flex;gap:8px;">
        <input type="text" id="${id}" placeholder="Ex: FECH-ALPHA-20260708-0001" value="${esc(v)}" style="flex:1;" onchange="salvarNumeroFechamentoAtual(this.value)">
        <button type="button" class="mic-btn" style="white-space:nowrap;" onclick="document.getElementById('${id}').value = gerarNumeroFechamento(); salvarNumeroFechamentoAtual(document.getElementById('${id}').value);">🔢 Gerar número</button>
      </div>
      <div class="section-hint" style="margin:6px 0 0;">Use o mesmo número neste A.O., B.O., Relatório Diário, Ronda e Vistoria deste turno — depois, na aba "Fechamento", digite esse número para gerar um PDF único com tudo o que foi registrado. Ele é lembrado automaticamente nos próximos formulários deste aparelho.</div>
    </div>
  `;
}

function micIconBtn(id){
  return `<button type="button" class="mic-btn compact" id="${id}_mic" onclick="toggleVoiceInput('${id}','${id}_mic')" title="Ditar por voz"><span class="mic-dot"></span><span class="mic-label">🎤</span></button>`;
}

function fld(id, label, value, opts){
  opts = opts || {};
  const type = opts.type || 'text';
  const placeholder = opts.placeholder || '';
  const textarea = !!opts.textarea;
  const voice = opts.voice !== false;
  const span = opts.span || 1;
  const micHtml = voice ? micIconBtn(id) : '';
  const inputHtml = textarea
    ? `<textarea id="${id}" placeholder="${esc(placeholder)}">${esc(value)}</textarea>`
    : `<input type="${type}" id="${id}" placeholder="${esc(placeholder)}" value="${esc(value)}">`;
  return `<div class="field" style="${span>1?'grid-column:span '+span+';':''}">
    <div class="field-label-row"><label style="margin:0;">${label}</label>${micHtml}</div>
    ${inputHtml}
  </div>`;
}

function selFld(id, label, options, value, span, onchange){
  span = span || 1;
  const onchangeAttr = onchange ? ` onchange="${onchange}"` : '';
  return `<div class="field" style="${span>1?'grid-column:span '+span+';':''}">
    <label>${label}</label>
    <select id="${id}"${onchangeAttr}>
      <option value="" ${!value?'selected':''}>—</option>
      ${options.map(o=>`<option ${o===value?'selected':''}>${o}</option>`).join('')}
    </select>
  </div>`;
}

/* ================= Anexos (fotos / arquivos) ================= */
function fileToDataURL(file){
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(r.result);
    r.onerror = reject;
    r.readAsDataURL(file);
  });
}

function compressImage(file, maxDim, quality){
  return new Promise((resolve, reject) => {
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      let width = img.width, height = img.height;
      if(width > maxDim || height > maxDim){
        if(width > height){ height = Math.round(height*maxDim/width); width = maxDim; }
        else { width = Math.round(width*maxDim/height); height = maxDim; }
      }
      const canvas = document.createElement('canvas');
      canvas.width = width; canvas.height = height;
      canvas.getContext('2d').drawImage(img, 0, 0, width, height);
      URL.revokeObjectURL(url);
      resolve(canvas.toDataURL('image/jpeg', quality));
    };
    img.onerror = reject;
    img.src = url;
  });
}

function renderAnexosField(formKey){
  return `
  <div class="field" style="grid-column:1/-1;">
    <div class="field-label-row"><label style="margin:0;">Anexar fotos / arquivos</label></div>
    <input type="file" accept="image/*,.pdf,.doc,.docx" multiple onchange="handleAnexoFiles('${formKey}', this)">
    <div class="anexos-list" id="anexosList_${formKey}">${anexosListHTML(formKey)}</div>
  </div>`;
}

function anexosListHTML(formKey){
  const list = anexosState[formKey] || [];
  return list.map(a=>`
    <div class="anexo-thumb">
      ${a.dataUrl && a.dataUrl.startsWith('data:image') ? `<img src="${a.dataUrl}">` : `<div class="anexo-file-icon">📄</div>`}
      <div class="anexo-name">${esc(a.name)}</div>
      <button type="button" class="remove-btn" onclick="removeAnexo('${formKey}',${a.id})">Remover</button>
    </div>
  `).join('') || `<div style="font-size:12px;color:var(--text-soft);">Nenhum anexo adicionado.</div>`;
}

async function handleAnexoFiles(formKey, input){
  const files = Array.from(input.files || []);
  if(!files.length) return;
  if(!anexosState[formKey]) anexosState[formKey] = [];
  for(const file of files){
    try{
      const dataUrl = file.type.startsWith('image/') ? await compressImage(file, 1000, 0.6) : await fileToDataURL(file);
      anexoSeq++;
      anexosState[formKey].push({id: anexoSeq, name: file.name, dataUrl});
    }catch(e){
      console.error(e);
      showToast('Erro ao anexar '+file.name);
    }
  }
  input.value = '';
  const el = document.getElementById('anexosList_'+formKey);
  if(el) el.innerHTML = anexosListHTML(formKey);
}

function removeAnexo(formKey, id){
  anexosState[formKey] = (anexosState[formKey]||[]).filter(a=>a.id!==id);
  const el = document.getElementById('anexosList_'+formKey);
  if(el) el.innerHTML = anexosListHTML(formKey);
}

/* ================= Croqui (foto do veículo + marcação da avaria) ================= */
function renderCroquiField(formKey){
  return `
  <div class="field" style="grid-column:1/-1;">
    <div class="field-label-row"><label style="margin:0;">Croqui do veículo — fotos e marcação da avaria</label></div>
    <input type="file" accept="image/*" capture="environment" onchange="handleCroquiPhoto('${formKey}', this)">
    <span class="voice-hint">Toque acima para tirar uma foto na hora — ela já entra direto no sistema. Pode adicionar quantas fotos precisar (frente, lateral, avaria de perto etc). Toque sobre cada foto para marcar o local do dano.</span>
    <div class="croqui-gallery" id="croquiGallery_${formKey}">${croquiGalleryHTML(formKey)}</div>
  </div>`;
}

function croquiGalleryHTML(formKey){
  const list = croquiState[formKey] || [];
  if(!list.length){
    return '<div style="font-size:12.5px;color:var(--text-soft);margin-top:8px;">Nenhuma foto adicionada ainda.</div>';
  }
  return list.map(item => `
    <div class="croqui-card">
      <div class="croqui-canvas-box">
        <canvas id="croqui_${formKey}_${item.id}" width="500" height="320" onclick="markCroqui(event,'${formKey}',${item.id})"></canvas>
      </div>
      <div class="croqui-actions">
        <button type="button" class="btn-secondary" onclick="clearCroquiMarks('${formKey}',${item.id})">Limpar marcações</button>
        <button type="button" class="btn-secondary" onclick="removeCroquiPhoto('${formKey}',${item.id})">Remover foto</button>
      </div>
    </div>
  `).join('');
}

function drawCroquiCanvas(formKey, itemId){
  const list = croquiState[formKey] || [];
  const item = list.find(x=>x.id===itemId);
  const canvas = document.getElementById('croqui_'+formKey+'_'+itemId);
  if(!canvas || !item) return;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0,0,canvas.width,canvas.height);
  if(item.bg){
    const img = new Image();
    img.onload = () => {
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      drawCroquiMarks(ctx, canvas, item.marks);
    };
    img.src = item.bg;
  }
}

function drawAllCroquiCanvases(formKey){
  (croquiState[formKey] || []).forEach(item => drawCroquiCanvas(formKey, item.id));
}

function drawCroquiMarks(ctx, canvas, marks){
  (marks||[]).forEach((m,i)=>{
    const x = m.x*canvas.width, y = m.y*canvas.height;
    ctx.beginPath();
    ctx.arc(x,y,11,0,2*Math.PI);
    ctx.fillStyle = 'rgba(140,47,57,0.88)';
    ctx.fill();
    ctx.strokeStyle = '#fff'; ctx.lineWidth = 2; ctx.stroke();
    ctx.fillStyle = '#fff'; ctx.font = 'bold 12px sans-serif';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(String(i+1), x, y);
  });
}

async function handleCroquiPhoto(formKey, input){
  const file = input.files && input.files[0];
  if(!file) return;
  try{
    const dataUrl = await compressImage(file, 1000, 0.65);
    if(!croquiState[formKey]) croquiState[formKey] = [];
    croquiSeq++;
    croquiState[formKey].push({ id: croquiSeq, bg: dataUrl, marks: [] });
    input.value = '';
    const gallery = document.getElementById('croquiGallery_'+formKey);
    if(gallery) gallery.innerHTML = croquiGalleryHTML(formKey);
    drawAllCroquiCanvases(formKey);
  }catch(e){
    console.error(e);
    showToast('Erro ao carregar a foto do croqui.');
  }
}

function markCroqui(evt, formKey, itemId){
  const canvas = evt.target;
  const rect = canvas.getBoundingClientRect();
  const x = (evt.clientX - rect.left) / rect.width;
  const y = (evt.clientY - rect.top) / rect.height;
  const item = (croquiState[formKey]||[]).find(i=>i.id===itemId);
  if(!item) return;
  item.marks.push({x,y});
  drawCroquiCanvas(formKey, itemId);
}

function clearCroquiMarks(formKey, itemId){
  const item = (croquiState[formKey]||[]).find(i=>i.id===itemId);
  if(item){ item.marks = []; drawCroquiCanvas(formKey, itemId); }
}

function removeCroquiPhoto(formKey, itemId){
  croquiState[formKey] = (croquiState[formKey]||[]).filter(i=>i.id!==itemId);
  const gallery = document.getElementById('croquiGallery_'+formKey);
  if(gallery) gallery.innerHTML = croquiGalleryHTML(formKey);
  drawAllCroquiCanvases(formKey);
}

function getCroquiFlattened(formKey){
  return (croquiState[formKey] || []).map(item => {
    const canvas = document.getElementById('croqui_'+formKey+'_'+item.id);
    if(!canvas) return null;
    try{ return canvas.toDataURL('image/jpeg', 0.7); }catch(e){ return null; }
  }).filter(Boolean);
}

function croquiStateFromRecord(croqui){
  const fotos = Array.isArray(croqui) ? croqui : (croqui ? [croqui] : []);
  return fotos.map(bg => ({ id: ++croquiSeq, bg, marks: [] }));
}

/* ================= Salvar / editar / excluir (genérico para A.O., Relatório e Vistoria) ================= */
function handleClear(type){
  if(editingType===type && editingId){ cancelEdit(); }
  else { clearGenericForm(type); }
}

function clearGenericForm(type){
  editingType = null; editingId = null; formPrefill = null;
  quickPrefillType = null; quickPrefillData = null;
  envolvidos = []; envolvidoSeq = 0; envolvidoAssinaturas = {};
  anexosState[type] = []; croquiState[type] = [];
  if(type==='ronda'){
    rondaRegioesAtivas = new Set();
    rondaExtraItens = []; rondaExtraSeq = 0; rondaAssinaturas = {};
    rondaContinuandoDeRascunho = false;
    descartarRascunhoRondaSilencioso(currentUnit);
  }
  render();
  showToast('Formulário limpo.');
}

function cancelEdit(){
  const type = editingType;
  editingType = null; editingId = null; formPrefill = null;
  envolvidos = []; envolvidoAssinaturas = {}; providenciaState = {};
  if(type){ anexosState[type] = []; croquiState[type] = []; }
  if(type==='ronda'){
    // Estávamos editando um registro de ronda já salvo (não um rascunho automático) —
    // ao cancelar, não deixa esse estado virar (nem apagar) um rascunho automático de ronda nova.
    rondaRegioesAtivas = new Set();
    rondaExtraItens = []; rondaExtraSeq = 0; rondaAssinaturas = {};
    rondaIgnorarProximoSalvamento = true;
    rondaContinuandoDeRascunho = false;
  }
  setView('list');
  showToast('Edição cancelada.');
}

async function saveGeneric(type, fields){
  const cfg = TYPES[type];
  const submitBtn = document.querySelector('.btn-primary');
  if(submitBtn){ submitBtn.disabled = true; submitBtn.style.opacity = '.6'; }

  let record, savedId, isEdit = false;
  if(editingType===type && editingId){
    const original = cfg.arr().find(x=>x.id===editingId);
    if(!original){
      showToast('Registro não encontrado.');
      if(submitBtn){ submitBtn.disabled = false; submitBtn.style.opacity = '1'; }
      return;
    }
    const historicoEdicoes = original.historicoEdicoes || [];
    historicoEdicoes.push({ em: new Date().toISOString(), por: fields.respNome || 'não informado', login: currentUser?.email || '—' });
    record = { ...original, ...fields, editado: true, historicoEdicoes };
    savedId = original.id;
    isEdit = true;
  } else {
    record = {
      id: Date.now(), tipo: type, protocolo: nextProtocolFor(cfg.prefix, cfg.arr()),
      status: 'Registrada', criadoEm: new Date().toISOString(), criadoTs: Date.now(), criadoPorLogin: currentUser?.email || '—',
      editado: false, historicoEdicoes: [], ...fields
    };
    savedId = record.id;
  }

  try{
    // Para registros novos, o carimbo de data/hora gravado no Firebase precisa ser o do
    // servidor (ServerValue.TIMESTAMP), não o do aparelho — é isso que a regra de segurança
    // confere para liberar a criação e destravar a janela de 48h de edição. O valor local
    // (record.criadoTs, em milissegundos do aparelho) continua sendo usado para exibição e
    // ordenação imediatas neste aparelho, inclusive offline, até o valor real do servidor
    // voltar pelo listener em tempo real.
    const wireRecord = isEdit ? record : { ...record, criadoTs: firebase.database.ServerValue.TIMESTAMP };
    await withOfflineTimeout(cfg.ref.child(String(savedId)).set(wireRecord));
    delete pendingOverlay[type][savedId];
    showToast(isEdit ? `${cfg.label} ${record.protocolo} atualizado(a) com sucesso.` : `${cfg.label} registrado(a) — protocolo ${record.protocolo}`);
  }catch(e){
    console.error('Falha ao salvar', e);
    if(e && e.code === 'PERMISSION_DENIED'){
      showToast('Não foi possível salvar: sua conta não tem uma equipe configurada (ou o registro está com equipe diferente da sua). Fale com o administrador para configurar seu login em team_logins.');
    } else {
      pendingOverlay[type][savedId] = { ...record, pendingSync: true };
      queueWrite(type, savedId, isEdit ? record : { ...record, criadoTs: firebase.database.ServerValue.TIMESTAMP });
      showToast('Sem conexão com a nuvem agora — o registro foi salvo neste aparelho e será sincronizado automaticamente quando a internet voltar.');
    }
  }finally{
    if(submitBtn){ submitBtn.disabled = false; submitBtn.style.opacity = '1'; }
  }

  editingType = null; editingId = null; formPrefill = null;
  anexosState[type] = []; croquiState[type] = [];
  descartarRascunho(type, currentUnit); // já foi salvo de verdade, o rascunho local não é mais necessário
  suprimirProximoRascunho = true;
  detailId = savedId; detailType = type;
  setView('detail');
}

const PRAZO_EDICAO_MS = 48 * 60 * 60 * 1000; // 48 horas

function passouPrazoEdicao(o){
  if(!o) return false;
  const ts = o.criadoTs || (o.criadoEm ? new Date(o.criadoEm).getTime() : null);
  if(!ts) return false;
  return (Date.now() - ts) > PRAZO_EDICAO_MS;
}

function podeMexerNoRegistro(o){
  if(!o) return false;
  if(passouPrazoEdicao(o)) return false;
  return !equipeAtual || !esc(o.equipe) || esc(o.equipe) === equipeAtual;
}

function bloqueioMsg(o, acao){
  if(!o) return null;
  if(passouPrazoEdicao(o)){
    return 'Não é possível '+acao+' este registro: já passaram mais de 48 horas desde o registro original. Depois desse prazo, nem mesmo quem criou o registro pode mais alterá-lo — isso protege a integridade dos dados.';
  }
  if(equipeAtual && esc(o.equipe) && esc(o.equipe) !== equipeAtual){
    return 'Acesso negado: este registro é da equipe '+esc(o.equipe)+'. Você está logado na equipe '+(equipeAtual||'—')+' e só pode '+acao+' registros da sua própria equipe.';
  }
  return null;
}

function avisoAcessoNegado(o, acao){
  const msg = bloqueioMsg(o, acao) || 'Não é possível '+acao+' este registro.';
  showToast(msg);
}
function tentarEditarBO(id){
  const o = occurrences.find(x=>x.id===id);
  const msg = bloqueioMsg(o, 'editar');
  if(msg){ showToast(msg); return; }
  openEdit(id);
}
function tentarEditarGeneric(id, type){
  const o = TYPES[type].arr().find(x=>x.id===id);
  const msg = bloqueioMsg(o, 'editar');
  if(msg){ showToast(msg); return; }
  openEditGeneric(id, type);
}
function tentarExcluir(id, type){
  const o = TYPES[type].arr().find(x=>x.id===id);
  const msg = bloqueioMsg(o, 'excluir');
  if(msg){ showToast(msg); return; }
  deleteGeneric(id, type);
}
function tentarAlterarStatus(id, type){
  const o = TYPES[type].arr().find(x=>x.id===id);
  const msg = bloqueioMsg(o, 'alterar o status de');
  if(msg){ showToast(msg); return; }
  cycleStatusGeneric(id, type);
}

async function cycleStatusGeneric(id, type){
  if(type==='rel') return; // no Relatório Diário, "status" controla Aberto/Encerrado — não entra no ciclo genérico
  const o = TYPES[type].arr().find(x=>x.id===id);
  if(!o) return;
  const order = ['Registrada','Encaminhada','Resolvida'];
  // No A.O., "status" já é usado para Aberta/Encerrada (controla o plantão em si),
  // então o ciclo Registrada/Encaminhada/Resolvida fica num campo próprio.
  const field = type==='ao' ? 'statusOcorrencia' : 'status';
  const atual = o[field] || 'Registrada';
  const novoStatus = order[(order.indexOf(atual)+1)%order.length];
  const record = { ...o, [field]: novoStatus };
  try{
    await withOfflineTimeout(TYPES[type].ref.child(String(id)).set(record));
    delete pendingOverlay[type][id];
    showToast('Status atualizado para: '+novoStatus);
  }catch(e){
    console.error(e);
    pendingOverlay[type][id] = { ...record, pendingSync: true };
    queueWrite(type, id, record);
    showToast('Sem conexão — status atualizado neste aparelho e será sincronizado automaticamente.');
    render();
  }
}

async function deleteGeneric(id, type){
  if(!confirm('Tem certeza que deseja excluir este registro? Esta ação não pode ser desfeita.')) return;
  try{
    await withOfflineTimeout(TYPES[type].ref.child(String(id)).remove());
    delete pendingOverlay[type][id];
    showToast('Registro excluído.');
  }catch(e){
    console.error(e);
    pendingOverlay[type][id] = null;
    queueRemove(type, id);
    showToast('Sem conexão — a exclusão será concluída quando a internet voltar.');
  }
  setView('list');
}

function openEditGeneric(id, type){
  const o = TYPES[type].arr().find(x=>x.id===id);
  if(!o) return;
  editingType = type; editingId = id; formPrefill = o;
  anexosState[type] = (o.anexos||[]).map((a,i)=>({id: i+1, name: a.name, dataUrl: a.dataUrl}));
  croquiState[type] = croquiStateFromRecord(o.croqui);
  relAssinaturas = { ...(o.assinaturas||{}) };
  if(type==='ao'){
    envolvidos = (o.envolvidos || []).map((e,i) => ({...e, id: i+1}));
    envolvidoSeq = envolvidos.length;
    envolvidoAssinaturas = {};
    envolvidos.forEach(e=>{ if(e.assinatura) envolvidoAssinaturas[e.id] = e.assinatura; });
  }
  setView(type+'_form');
}

/* ================= Vínculo B.O. → A.O. ================= */
function buscarAO(silent){
  const num = (document.getElementById('f_numeroAO')?.value || '').trim().toLowerCase();
  if(!num){ if(!silent) showToast('Digite o número do A.O. para buscar.'); return; }
  const found = aos.find(a => (a.protocolo||'').toLowerCase().includes(num));
  if(!found){ if(!silent) showToast('Nenhum A.O. encontrado com esse número.'); return; }

  const numAtendStr = (document.getElementById('f_numeroAtendimento')?.value || '').trim();
  const atendimentos = found.atendimentos || [];
  let atendimento = null;
  if(numAtendStr){
    const n = parseInt(numAtendStr, 10);
    atendimento = atendimentos.find(a => Number(a.numero) === n) || atendimentos[n-1] || null;
    if(!atendimento){
      if(!silent) showToast('Não encontrei o atendimento nº '+numAtendStr+' neste A.O. Confira o número e tente de novo.');
      return;
    }
  } else {
    atendimento = atendimentos[0] || null;
  }

  const set = (id,v) => { const el = document.getElementById(id); if(el) el.value = v || ''; };
  // Dados da guarnição vêm sempre do plantão (A.O.)
  set('f_data', found.data);
  set('f_viatura', found.viatura);
  set('f_talao', found.talao);
  set('f_equipe', found.equipe);
  set('f_motorista', found.motorista);
  set('f_encarregado', found.encarregado);
  set('f_auxiliar', found.auxiliar);
  // Horário: do atendimento específico, se houver; senão do plantão
  set('f_horaInicio', (atendimento && (atendimento.horaInicio || atendimento.hora)) || found.horaInicio || found.hora);
  set('f_horaFim', (atendimento && atendimento.horaFim) || found.horaFim);
  // Dados da ocorrência em si vêm do atendimento específico selecionado
  const dadosOcorrencia = atendimento || found;
  set('f_numeroAOCecom', dadosOcorrencia.numeroCecom);
  set('f_endereco', dadosOcorrencia.endereco);
  set('f_bairro', dadosOcorrencia.bairro);
  set('f_natureza', dadosOcorrencia.natureza);
  set('f_codigo', dadosOcorrencia.codigo);
  set('f_historico', dadosOcorrencia.historico);
  if(dadosOcorrencia.codigoGeral){
    set('f_codigoGeral', dadosOcorrencia.codigoGeral);
    const sel = document.getElementById('f_codigoGeral_selecionado');
    if(sel) sel.innerHTML = `<span>✓ Selecionado: <strong>${esc(dadosOcorrencia.codigoGeral)}</strong></span><button type="button" class="remove-btn" onclick="limparCodigoCatalogo('f_codigoGeral')">Remover</button>`;
  }
  const rotuloAtend = atendimento ? ' — atendimento nº '+String(atendimento.numero||1).padStart(2,'0') : '';
  const pessoasImportadas = importarEnvolvidosDoAO(dadosOcorrencia);
  if(pessoasImportadas > 0){
    rerenderPreservandoCampos(render);
    showToast('Dados do A.O. '+found.protocolo+rotuloAtend+' importados com sucesso, incluindo endereço e '+pessoasImportadas+' pessoa(s) qualificada(s) (vítima, indiciado, testemunha, etc).');
  } else {
    showToast('Dados do A.O. '+found.protocolo+rotuloAtend+' importados com sucesso, incluindo endereço.');
  }
}

/* Importa para o B.O. as pessoas já qualificadas (vítima, indiciado, testemunha, comunicante,
   condutor) no atendimento do A.O. vinculado, para não precisar digitar tudo de novo.
   Se o B.O. já tiver envolvidos preenchidos manualmente, pede confirmação antes de substituir.
   Retorna a quantidade de pessoas importadas (0 se nada foi importado). */
function importarEnvolvidosDoAO(dadosOcorrencia){
  const origem = (dadosOcorrencia && Array.isArray(dadosOcorrencia.envolvidos)) ? dadosOcorrencia.envolvidos : [];
  if(origem.length === 0) return 0;
  if(envolvidos.length > 0){
    const ok = confirm('Este A.O. tem '+origem.length+' pessoa(s) já qualificada(s) (vítima, indiciado, testemunha, etc). Substituir os envolvidos já preenchidos neste B.O. pelos dados do A.O.?');
    if(!ok) return 0;
  }
  envolvidoAssinaturas = {};
  envolvidos = origem.map(e => {
    envolvidoSeq++;
    const copia = { ...e, id: envolvidoSeq };
    if(copia.assinatura) envolvidoAssinaturas[copia.id] = copia.assinatura;
    return copia;
  });
  return envolvidos.length;
}

/* ================= A.O. — Atendimento de Ocorrência ================= */
function abrirAbaAO(){
  const plantao = getPlantaoAberto();
  if(plantao){
    aoSubView = null;
    editingType = null; editingId = null; formPrefill = null;
    quickPrefillType = null; quickPrefillData = null;
    setView('ao_form');
  } else {
    startNewForm('ao');
  }
}

function getPlantaoAberto(){
  if(!plantaoAbertoId) return null;
  const list = TYPES['ao'].arr(); // inclui registros ainda não sincronizados (offline)
  const p = list.find(x=>String(x.id)===String(plantaoAbertoId));
  if(p && p.status!=='Encerrada') return p;
  if(list.length === 0) return null; // dados ainda carregando — não apaga o estado local
  setPlantaoAberto(null);
  return null;
}

function setPlantaoAberto(id){
  plantaoAbertoId = id;
  plantaoAbertoIdStore[currentUnit] = id;
  saveUnitScopedId('plantaoAbertoId', currentUnit, id);
}

function mirrarUltimoAtendimento(fields, atendimentos){
  const ultimo = atendimentos[atendimentos.length-1];
  if(!ultimo) return fields;
  fields.endereco = ultimo.endereco; fields.bairro = ultimo.bairro;
  fields.natureza = ultimo.natureza; fields.codigo = ultimo.codigo; fields.codigoGeral = ultimo.codigoGeral;
  fields.historico = ultimo.historico;
  return fields;
}

function renderAOForm(){
  if(editAtendimentoPlantaoId){
    const p = TYPES['ao'].arr().find(x=>x.id===editAtendimentoPlantaoId);
    if(p){ renderEditarAtendimentoForm(p, editingAtendimentoIndex); return; }
    editAtendimentoPlantaoId = null; editingAtendimentoIndex = null;
  }
  if(editingType==='ao' && editingId){
    renderEditarPlantaoForm();
    return;
  }
  const plantao = getPlantaoAberto();
  if(plantao){
    if(aoSubView === 'novoAtendimento'){ renderNovoAtendimentoForm(plantao); return; }
    if(aoSubView === 'encerrar'){ renderEncerrarPlantaoForm(plantao); return; }
    renderPlantaoAbertoView(plantao);
    return;
  }
  renderNovoPlantaoForm();
}

/* ---------- 1) Abrir um novo plantão (primeiro atendimento) ---------- */
function renderNovoPlantaoForm(){
  const app = document.getElementById('app');
  const fp = (quickPrefillType==='ao' && quickPrefillData) || {};
  app.innerHTML = `
  <div class="card">
    <div class="section">
      <div class="section-head"><span class="section-num">A.O.</span><h2>Abrir plantão — Atendimento de Ocorrência</h2></div>
      <div class="section-hint">Preencha os dados da guarnição uma única vez. Depois de salvar, você poderá adicionar quantos atendimentos precisar durante o plantão, sem repetir esses dados — só fecha tudo no fim do plantão.</div>
      <div class="grid grid-3">
        <div class="field"><label>Data</label><input type="date" id="ao_data" value="${esc(fp.data)}"></div>
        ${equipeLockedField('ao_equipe', fp.equipe || equipeAtual)}
        <div class="field"></div>
      </div>
      <div class="grid grid-2" style="margin-top:14px;">
        ${selFld('ao_viatura','Viatura (VTR)', VTRS, fp.viatura)}
        <div class="field"><label>Talão da viatura (do dia)</label><input type="text" id="ao_talao" placeholder="Ex: 001234" value="${esc(fp.talao)}"></div>
      </div>
      <div class="grid grid-3" style="margin-top:14px;">
        ${fld('ao_motorista','Nome do motorista', fp.motorista)}
        ${fld('ao_encarregado','Nome do encarregado', fp.encarregado)}
        ${fld('ao_auxiliar','Nome do auxiliar', fp.auxiliar)}
      </div>
    </div>
    <div class="section">
      <div class="section-head"><span class="section-num">02</span><h2>Primeiro atendimento — local e natureza</h2></div>
      <div class="section-hint">Horário e km ficam registrados aqui e em cada atendimento por sequência — o plantão em si não precisa desses dados.</div>
      <div class="grid grid-4">
        <div class="field"><label>Número do A.O. (CECOM)</label><input type="text" id="ao_at_numeroCecom" placeholder="Nº passado pelo CECOM" value="${esc(fp.atNumeroCecom)}"></div>
        <div class="field"><label>Hora inicial do atendimento</label><input type="text" inputmode="numeric" pattern="[0-9]{2}:[0-9]{2}" maxlength="5" placeholder="HH:MM" class="time-input" id="ao_at_horaInicio" value="${esc(fp.atHoraInicio)}"></div>
        <div class="field"><label>Hora final do atendimento</label><input type="text" inputmode="numeric" pattern="[0-9]{2}:[0-9]{2}" maxlength="5" placeholder="HH:MM" class="time-input" id="ao_at_horaFim" value="${esc(fp.atHoraFim)}"></div>
        <div class="field"><label>Km inicial do atendimento</label><input type="text" id="ao_at_kmInicial" placeholder="Ex: 84.230 km" value="${esc(fp.atKmInicial)}"></div>
      </div>
      <div class="grid grid-2" style="margin-top:14px;">
        <div class="field"><label>Km final do atendimento</label><input type="text" id="ao_at_kmFinal" placeholder="Ex: 84.245 km" value="${esc(fp.atKmFinal)}"></div>
        <div class="field"></div>
      </div>
      <div class="grid grid-2" style="margin-top:14px;">
        ${fld('ao_endereco','Endereço / local', fp.endereco)}
        ${fld('ao_bairro','Bairro', fp.bairro)}
      </div>
      <div class="grid grid-2" style="margin-top:14px;">
        ${selFld('ao_natureza','Natureza da ocorrência', NATUREZAS, fp.natureza, 1, "preencherCodigoNatureza('ao_natureza','ao_codigo')")}
        ${fld('ao_codigo','Código interno (opcional)', fp.codigo, {voice:false})}
      </div>
      <div class="grid grid-1" style="margin-top:14px;">
        ${selCatalogoCodigos('ao_codigoGeral', fp.codigoGeral)}
      </div>
    </div>
    <div class="section">
      <div class="section-head"><span class="section-num">03</span><h2>Qualificação do indivíduo</h2></div>
      <div id="envolvidosList">${renderEnvolvidosHTML()}</div>
      <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:6px;">
        <button class="add-btn ghost" onclick="addEnvolvido('Comunicante')">+ Comunicante</button>
        <button class="add-btn ghost" onclick="addEnvolvido('Vítima')">+ Vítima</button>
        <button class="add-btn ghost" onclick="addEnvolvido('Indiciado')">+ Indiciado</button>
        <button class="add-btn ghost" onclick="addEnvolvido('Condutor')">+ Condutor</button>
        <button class="add-btn ghost" onclick="addEnvolvido('Testemunha')">+ Testemunha</button>
      </div>
    </div>
    <div class="section">
      <div class="section-head"><span class="section-num">04</span><h2>Relato</h2></div>
      ${fld('ao_historico','Relato da ocorrência', fp.historico, {textarea:true, span:2})}
    </div>
    <div class="section">
      <div class="section-head"><span class="section-num">05</span><h2>Croqui do veículo</h2></div>
      <div class="grid grid-1">${renderCroquiField('ao')}</div>
    </div>
    <div class="section">
      <div class="section-head"><span class="section-num">06</span><h2>Anexos</h2></div>
      <div class="grid grid-1">${renderAnexosField('ao')}</div>
    </div>
    <div class="section">
      <div class="section-head"><span class="section-num">07</span><h2>Responsável pelo registro</h2></div>
      <div class="grid grid-3">
        ${fld('ao_respNome','Nome do GCM responsável', fp.respNome)}
        ${fld('ao_respMat','Matrícula', fp.respMat, {voice:false})}
        ${selFld('ao_respGrad','Graduação / posto', GRADUACOES, fp.respGrad)}
      </div>
    </div>
    <div class="form-actions">
      <button class="btn-text" onclick="handleClear('ao')">Limpar formulário</button>
      <button class="btn-primary" onclick="submitNovoPlantao()">Abrir plantão e registrar atendimento</button>
    </div>
  </div>
  ${envSigModalHTML()}`;
  drawAllCroquiCanvases('ao');
  setupEnvSigCanvas();
}

async function submitNovoPlantao(){
  syncEnvolvidosFromDOM();
  const data = fieldVal2('ao_data');
  const endereco = fieldVal2('ao_endereco');
  const historico = fieldVal2('ao_historico');
  if(!data || !endereco || !historico.trim()){
    showToast('Preencha ao menos data, endereço e relato do primeiro atendimento.');
    return;
  }
  const primeiroAtendimento = {
    numero: 1,
    numeroCecom: fieldVal2('ao_at_numeroCecom'),
    horaInicio: fieldVal2('ao_at_horaInicio'),
    horaFim: fieldVal2('ao_at_horaFim'),
    kmInicial: fieldVal2('ao_at_kmInicial'),
    kmFinal: fieldVal2('ao_at_kmFinal'),
    hora: fieldVal2('ao_at_horaInicio'), // mantido por compatibilidade com registros/telas antigas
    endereco, bairro: fieldVal2('ao_bairro'),
    natureza: fieldVal2('ao_natureza'), codigo: fieldVal2('ao_codigo'), codigoGeral: fieldVal2('ao_codigoGeral'),
    historico,
    envolvidos: JSON.parse(JSON.stringify(envolvidos)),
    croqui: getCroquiFlattened('ao'),
    anexos: (anexosState['ao']||[]).map(a=>({name:a.name, dataUrl:a.dataUrl}))
  };
  let fields = {
    tipo: 'ao', status: 'Aberta', statusOcorrencia: 'Registrada',
    data, equipe: fieldVal2('ao_equipe'), viatura: fieldVal2('ao_viatura'),
    talao: fieldVal2('ao_talao'),
    motorista: fieldVal2('ao_motorista'), encarregado: fieldVal2('ao_encarregado'), auxiliar: fieldVal2('ao_auxiliar'),
    respNome: fieldVal2('ao_respNome'), respMat: fieldVal2('ao_respMat'), respGrad: fieldVal2('ao_respGrad'),
    atendimentos: [primeiroAtendimento]
  };
  fields = mirrarUltimoAtendimento(fields, fields.atendimentos);
  await saveGeneric('ao', fields);
  if(detailType==='ao' && detailId){ setPlantaoAberto(detailId); }
  envolvidos = []; envolvidoAssinaturas = {};
}

/* ---------- 2) Plantão em aberto: resumo + lista de atendimentos ---------- */
function renderPlantaoAbertoView(plantao){
  const app = document.getElementById('app');
  const atendimentos = plantao.atendimentos || [];
  app.innerHTML = `
  <div class="card">
    <div class="section">
      <div class="section-head"><span class="section-num">A.O.</span><h2>Plantão em aberto — ${plantao.protocolo}</h2></div>
      <div class="section-hint">${formatDateBR(plantao.data)} · Equipe ${plantao.equipe||'—'} · Viatura ${plantao.viatura||'—'} · Motorista ${plantao.motorista||'—'}</div>
      <div style="display:flex;gap:10px;flex-wrap:wrap;margin-top:14px;">
        <button class="btn-primary" onclick="abrirNovoAtendimento()">➕ Novo atendimento</button>
        <button class="btn-secondary" onclick="abrirEncerrarPlantao()">🔒 Encerrar plantão</button>
        <button class="btn-secondary" onclick="openDetail(${plantao.id},'ao')">Ver ficha completa</button>
      </div>
    </div>
    <div class="section">
      <div class="section-head"><span class="section-num">02</span><h2>Atendimentos deste plantão (${atendimentos.length})</h2></div>
      <div class="section-hint">${atendimentos.length ? 'Toque em um atendimento para corrigir os dados dele.' : ''}</div>
      ${atendimentos.length ? atendimentos.map((a,i)=>`
        <div class="occ-row" onclick="abrirEditarAtendimento(${plantao.id},${i})">
          <div><span class="type-badge type-ao">Atend. ${String(a.numero||i+1).padStart(2,'0')}</span></div>
          <div>
            <div class="occ-nat">${a.natureza||'—'}</div>
            <div class="occ-sub">${a.endereco||''}${a.bairro?' — '+a.bairro:''}</div>
          </div>
          <div class="occ-date">${a.horaInicio||a.hora||'—'}${a.horaFim? ' às '+a.horaFim:''}</div>
          <div class="occ-sub">${(a.envolvidos||[]).length} envolvido(s)</div>
          <div style="text-align:center;font-size:16px;">✏️</div>
        </div>
      `).join('') : '<div class="empty-state">Nenhum atendimento registrado ainda neste plantão.</div>'}
    </div>
  </div>`;
}

function abrirNovoAtendimento(){
  aoSubView = 'novoAtendimento';
  envolvidos = []; envolvidoSeq = 0; envolvidoAssinaturas = {};
  anexosState['ao'] = []; croquiState['ao'] = [];
  render();
}

function abrirEditarAtendimento(plantaoId, index){
  const plantao = TYPES['ao'].arr().find(x=>x.id===plantaoId);
  if(!plantao) return;
  const msg = bloqueioMsg(plantao, 'editar');
  if(msg){ showToast(msg); return; }
  const a = (plantao.atendimentos||[])[index];
  if(!a) return;
  editAtendimentoPlantaoId = plantaoId;
  editingAtendimentoIndex = index;
  envolvidos = (a.envolvidos || []).map((e,i) => ({...e, id: i+1}));
  envolvidoSeq = envolvidos.length;
  envolvidoAssinaturas = {};
  envolvidos.forEach(e=>{ if(e.assinatura) envolvidoAssinaturas[e.id] = e.assinatura; });
  anexosState['ao'] = (a.anexos||[]).map((x,i)=>({id: i+1, name: x.name, dataUrl: x.dataUrl}));
  croquiState['ao'] = croquiStateFromRecord(a.croqui);
  setView('ao_form');
}

function cancelarEdicaoAtendimento(){
  const plantaoId = editAtendimentoPlantaoId;
  const plantao = plantaoId ? TYPES['ao'].arr().find(x=>x.id===plantaoId) : null;
  editAtendimentoPlantaoId = null;
  editingAtendimentoIndex = null;
  envolvidos = []; envolvidoSeq = 0; envolvidoAssinaturas = {};
  if(plantao && plantao.status === 'Encerrada'){
    detailId = plantao.id; detailType = 'ao';
    setView('detail');
  } else {
    aoSubView = null;
    setView('ao_form');
  }
}

function cancelarNovoAtendimento(){
  aoSubView = null;
  render();
}

/* ---------- 3) Formulário rápido para um novo atendimento dentro do plantão ---------- */
function renderNovoAtendimentoForm(plantao){
  const app = document.getElementById('app');
  const proximoNumero = (plantao.atendimentos||[]).length + 1;
  app.innerHTML = `
  <div class="card">
    <div class="section">
      <div class="section-head"><span class="section-num">A.O.</span><h2>Novo atendimento — Plantão ${plantao.protocolo}</h2></div>
      <div class="section-hint">Atendimento nº ${String(proximoNumero).padStart(2,'0')} deste plantão. Os dados da guarnição já estão registrados — não precisa repetir.</div>
      <div class="grid grid-4">
        <div class="field"><label>Número do A.O. (CECOM)</label><input type="text" id="at_numeroCecom" placeholder="Nº passado pelo CECOM" value=""></div>
        <div class="field"><label>Hora inicial</label><input type="text" inputmode="numeric" pattern="[0-9]{2}:[0-9]{2}" maxlength="5" placeholder="HH:MM" class="time-input" id="at_horaInicio" value=""></div>
        <div class="field"><label>Hora final</label><input type="text" inputmode="numeric" pattern="[0-9]{2}:[0-9]{2}" maxlength="5" placeholder="HH:MM" class="time-input" id="at_horaFim" value=""></div>
        <div class="field"><label>Km inicial</label><input type="text" id="at_kmInicial" placeholder="Ex: 84.230 km" value=""></div>
      </div>
      <div class="grid grid-2" style="margin-top:14px;">
        <div class="field"><label>Km final</label><input type="text" id="at_kmFinal" placeholder="Ex: 84.245 km" value=""></div>
        <div class="field"></div>
      </div>
    </div>
    <div class="section">
      <div class="section-head"><span class="section-num">01</span><h2>Local e natureza</h2></div>
      <div class="grid grid-2">
        ${fld('at_endereco','Endereço / local', '')}
        ${fld('at_bairro','Bairro', '')}
      </div>
      <div class="grid grid-2" style="margin-top:14px;">
        ${selFld('at_natureza','Natureza da ocorrência', NATUREZAS, '', 1, "preencherCodigoNatureza('at_natureza','at_codigo')")}
        ${fld('at_codigo','Código interno (opcional)', '', {voice:false})}
      </div>
      <div class="grid grid-1" style="margin-top:14px;">
        ${selCatalogoCodigos('at_codigoGeral', '')}
      </div>
    </div>
    <div class="section">
      <div class="section-head"><span class="section-num">02</span><h2>Qualificação do indivíduo</h2></div>
      <div id="envolvidosList">${renderEnvolvidosHTML()}</div>
      <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:6px;">
        <button class="add-btn ghost" onclick="addEnvolvido('Comunicante')">+ Comunicante</button>
        <button class="add-btn ghost" onclick="addEnvolvido('Vítima')">+ Vítima</button>
        <button class="add-btn ghost" onclick="addEnvolvido('Indiciado')">+ Indiciado</button>
        <button class="add-btn ghost" onclick="addEnvolvido('Condutor')">+ Condutor</button>
        <button class="add-btn ghost" onclick="addEnvolvido('Testemunha')">+ Testemunha</button>
      </div>
    </div>
    <div class="section">
      <div class="section-head"><span class="section-num">03</span><h2>Relato</h2></div>
      ${fld('at_historico','Relato da ocorrência', '', {textarea:true, span:2})}
    </div>
    <div class="section">
      <div class="section-head"><span class="section-num">04</span><h2>Croqui do veículo</h2></div>
      <div class="grid grid-1">${renderCroquiField('ao')}</div>
    </div>
    <div class="section">
      <div class="section-head"><span class="section-num">05</span><h2>Anexos</h2></div>
      <div class="grid grid-1">${renderAnexosField('ao')}</div>
    </div>
    <div class="form-actions">
      <button class="btn-text" onclick="cancelarNovoAtendimento()">Cancelar</button>
      <button class="btn-primary" onclick="submitNovoAtendimento()">Salvar atendimento</button>
    </div>
  </div>
  ${envSigModalHTML()}`;
  drawAllCroquiCanvases('ao');
  setupEnvSigCanvas();
}

async function submitNovoAtendimento(){
  syncEnvolvidosFromDOM();
  const plantao = getPlantaoAberto();
  if(!plantao){ showToast('Nenhum plantão em aberto.'); aoSubView = null; render(); return; }
  if(passouPrazoEdicao(plantao)){
    showToast('Não é possível adicionar atendimentos: já passaram mais de 48 horas desde a abertura deste plantão. Abra um novo plantão.');
    return;
  }
  const endereco = fieldVal2('at_endereco');
  const historico = fieldVal2('at_historico');
  if(!endereco || !historico.trim()){
    showToast('Preencha ao menos o endereço e o relato do atendimento.');
    return;
  }
  const novoAtendimento = {
    numero: (plantao.atendimentos||[]).length + 1,
    numeroCecom: fieldVal2('at_numeroCecom'),
    horaInicio: fieldVal2('at_horaInicio'), horaFim: fieldVal2('at_horaFim'),
    kmInicial: fieldVal2('at_kmInicial'), kmFinal: fieldVal2('at_kmFinal'),
    hora: fieldVal2('at_horaInicio'), // mantido por compatibilidade com registros/telas antigas
    endereco, bairro: fieldVal2('at_bairro'),
    natureza: fieldVal2('at_natureza'), codigo: fieldVal2('at_codigo'), codigoGeral: fieldVal2('at_codigoGeral'),
    historico,
    envolvidos: JSON.parse(JSON.stringify(envolvidos)),
    croqui: getCroquiFlattened('ao'),
    anexos: (anexosState['ao']||[]).map(a=>({name:a.name, dataUrl:a.dataUrl}))
  };
  const atendimentos = [...(plantao.atendimentos||[]), novoAtendimento];
  let mirror = mirrarUltimoAtendimento({}, atendimentos);
  const updates = { atendimentos, ...mirror };
  const submitBtn = document.querySelector('.btn-primary');
  if(submitBtn){ submitBtn.disabled = true; submitBtn.style.opacity = '.6'; }
  try{
    await withOfflineTimeout(TYPES['ao'].ref.child(String(plantao.id)).update(updates));
    showToast('Atendimento nº '+String(novoAtendimento.numero).padStart(2,'0')+' registrado neste plantão.');
  }catch(e){
    console.error(e);
    const merged = { ...plantao, ...updates };
    pendingOverlay['ao'][plantao.id] = { ...merged, pendingSync: true };
    queueWrite('ao', plantao.id, merged);
    showToast('Sem conexão — atendimento salvo neste aparelho e será sincronizado automaticamente.');
  }finally{
    if(submitBtn){ submitBtn.disabled = false; submitBtn.style.opacity = '1'; }
  }
  envolvidos = []; envolvidoSeq = 0; envolvidoAssinaturas = {};
  anexosState['ao'] = []; croquiState['ao'] = [];
  aoSubView = null;
  render();
}

/* ---------- 3b) Editar um atendimento já existente dentro do plantão ---------- */
function renderEditarAtendimentoForm(plantao, index){
  const app = document.getElementById('app');
  const a = (plantao.atendimentos||[])[index] || {};
  app.innerHTML = `
  <div class="card">
    <div class="edit-banner">
      <span>✏️ Editando o atendimento nº ${String(a.numero||index+1).padStart(2,'0')} do plantão <strong>${plantao.protocolo}</strong>.</span>
      <button onclick="cancelarEdicaoAtendimento()">Cancelar edição</button>
    </div>
    <div class="section">
      <div class="section-head"><span class="section-num">A.O.</span><h2>Atendimento nº ${String(a.numero||index+1).padStart(2,'0')} — Plantão ${plantao.protocolo}</h2></div>
      <div class="grid grid-4">
        <div class="field"><label>Número do A.O. (CECOM)</label><input type="text" id="at_numeroCecom" placeholder="Nº passado pelo CECOM" value="${esc(a.numeroCecom)}"></div>
        <div class="field"><label>Hora inicial</label><input type="text" inputmode="numeric" pattern="[0-9]{2}:[0-9]{2}" maxlength="5" placeholder="HH:MM" class="time-input" id="at_horaInicio" value="${esc(a.horaInicio||a.hora)}"></div>
        <div class="field"><label>Hora final</label><input type="text" inputmode="numeric" pattern="[0-9]{2}:[0-9]{2}" maxlength="5" placeholder="HH:MM" class="time-input" id="at_horaFim" value="${esc(a.horaFim)}"></div>
        <div class="field"><label>Km inicial</label><input type="text" id="at_kmInicial" placeholder="Ex: 84.230 km" value="${esc(a.kmInicial)}"></div>
      </div>
      <div class="grid grid-2" style="margin-top:14px;">
        <div class="field"><label>Km final</label><input type="text" id="at_kmFinal" placeholder="Ex: 84.245 km" value="${esc(a.kmFinal)}"></div>
        <div class="field"></div>
      </div>
    </div>
    <div class="section">
      <div class="section-head"><span class="section-num">01</span><h2>Local e natureza</h2></div>
      <div class="grid grid-2">
        ${fld('at_endereco','Endereço / local', a.endereco)}
        ${fld('at_bairro','Bairro', a.bairro)}
      </div>
      <div class="grid grid-2" style="margin-top:14px;">
        ${selFld('at_natureza','Natureza da ocorrência', NATUREZAS, a.natureza, 1, "preencherCodigoNatureza('at_natureza','at_codigo')")}
        ${fld('at_codigo','Código interno (opcional)', a.codigo, {voice:false})}
      </div>
      <div class="grid grid-1" style="margin-top:14px;">
        ${selCatalogoCodigos('at_codigoGeral', a.codigoGeral)}
      </div>
    </div>
    <div class="section">
      <div class="section-head"><span class="section-num">02</span><h2>Qualificação do indivíduo</h2></div>
      <div id="envolvidosList">${renderEnvolvidosHTML()}</div>
      <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:6px;">
        <button class="add-btn ghost" onclick="addEnvolvido('Comunicante')">+ Comunicante</button>
        <button class="add-btn ghost" onclick="addEnvolvido('Vítima')">+ Vítima</button>
        <button class="add-btn ghost" onclick="addEnvolvido('Indiciado')">+ Indiciado</button>
        <button class="add-btn ghost" onclick="addEnvolvido('Condutor')">+ Condutor</button>
        <button class="add-btn ghost" onclick="addEnvolvido('Testemunha')">+ Testemunha</button>
      </div>
    </div>
    <div class="section">
      <div class="section-head"><span class="section-num">03</span><h2>Relato</h2></div>
      ${fld('at_historico','Relato da ocorrência', a.historico, {textarea:true, span:2})}
    </div>
    <div class="section">
      <div class="section-head"><span class="section-num">04</span><h2>Croqui do veículo</h2></div>
      <div class="grid grid-1">${renderCroquiField('ao')}</div>
    </div>
    <div class="section">
      <div class="section-head"><span class="section-num">05</span><h2>Anexos</h2></div>
      <div class="grid grid-1">${renderAnexosField('ao')}</div>
    </div>
    <div class="form-actions">
      <button class="btn-text" onclick="cancelarEdicaoAtendimento()">Cancelar edição</button>
      <button class="btn-primary" onclick="submitEdicaoAtendimento()">Salvar alterações</button>
    </div>
  </div>
  ${envSigModalHTML()}`;
  drawAllCroquiCanvases('ao');
  setupEnvSigCanvas();
}

async function submitEdicaoAtendimento(){
  syncEnvolvidosFromDOM();
  const plantao = TYPES['ao'].arr().find(x=>x.id===editAtendimentoPlantaoId);
  if(!plantao){ showToast('Registro não encontrado.'); editAtendimentoPlantaoId = null; editingAtendimentoIndex = null; setView('list'); return; }
  const msg = bloqueioMsg(plantao, 'editar');
  if(msg){ showToast(msg); return; }
  const index = editingAtendimentoIndex;
  const original = (plantao.atendimentos||[])[index];
  if(original === undefined){ showToast('Atendimento não encontrado.'); editAtendimentoPlantaoId = null; editingAtendimentoIndex = null; setView('list'); return; }
  const endereco = fieldVal2('at_endereco');
  const historico = fieldVal2('at_historico');
  if(!endereco || !historico.trim()){
    showToast('Preencha ao menos o endereço e o relato do atendimento.');
    return;
  }
  const atendimentoAtualizado = {
    ...original,
    numeroCecom: fieldVal2('at_numeroCecom'),
    horaInicio: fieldVal2('at_horaInicio'), horaFim: fieldVal2('at_horaFim'),
    kmInicial: fieldVal2('at_kmInicial'), kmFinal: fieldVal2('at_kmFinal'),
    hora: fieldVal2('at_horaInicio'), // mantido por compatibilidade com registros/telas antigas
    endereco, bairro: fieldVal2('at_bairro'),
    natureza: fieldVal2('at_natureza'), codigo: fieldVal2('at_codigo'), codigoGeral: fieldVal2('at_codigoGeral'),
    historico,
    envolvidos: JSON.parse(JSON.stringify(envolvidos)),
    croqui: getCroquiFlattened('ao'),
    anexos: (anexosState['ao']||[]).map(a=>({name:a.name, dataUrl:a.dataUrl}))
  };
  const atendimentos = [...(plantao.atendimentos||[])];
  atendimentos[index] = atendimentoAtualizado;
  let mirror = mirrarUltimoAtendimento({}, atendimentos);
  const updates = { atendimentos, ...mirror };
  const submitBtn = document.querySelector('.btn-primary');
  if(submitBtn){ submitBtn.disabled = true; submitBtn.style.opacity = '.6'; }
  try{
    await withOfflineTimeout(TYPES['ao'].ref.child(String(plantao.id)).update(updates));
    showToast('Atendimento nº '+String(atendimentoAtualizado.numero).padStart(2,'0')+' atualizado.');
  }catch(e){
    console.error(e);
    const merged = { ...plantao, ...updates };
    pendingOverlay['ao'][plantao.id] = { ...merged, pendingSync: true };
    queueWrite('ao', plantao.id, merged);
    showToast('Sem conexão — alteração salva neste aparelho e será sincronizada automaticamente.');
  }finally{
    if(submitBtn){ submitBtn.disabled = false; submitBtn.style.opacity = '1'; }
  }
  envolvidos = []; envolvidoSeq = 0; envolvidoAssinaturas = {};
  anexosState['ao'] = []; croquiState['ao'] = [];
  editingAtendimentoIndex = null;
  const plantaoIdSalvo = editAtendimentoPlantaoId;
  editAtendimentoPlantaoId = null;
  const statusAtual = (TYPES['ao'].arr().find(x=>x.id===plantaoIdSalvo) || plantao).status;
  if(statusAtual === 'Encerrada'){
    detailId = plantaoIdSalvo; detailType = 'ao';
    setView('detail');
  } else {
    aoSubView = null;
    setView('ao_form');
  }
}

/* ---------- 4) Encerrar plantão ---------- */
function abrirEncerrarPlantao(){
  aoSubView = 'encerrar';
  render();
}
function cancelarEncerramento(){
  aoSubView = null;
  render();
}

function renderEncerrarPlantaoForm(plantao){
  const app = document.getElementById('app');
  relAssinaturas = { ...(plantao.assinaturas||{}) };
  app.innerHTML = `
  <div class="card">
    <div class="section">
      <div class="section-head"><span class="section-num">A.O.</span><h2>Encerrar plantão — ${plantao.protocolo}</h2></div>
      <div class="section-hint">Preencha os dados finais. Depois de encerrado, os ${(plantao.atendimentos||[]).length} atendimento(s) deste plantão viram um único arquivo/ficha para impressão ou para salvar em PDF — economizando papel, já que não é preciso mais imprimir um A.O. separado para cada atendimento. Ninguém mais poderá adicionar novos atendimentos a este plantão depois de encerrado.</div>
    </div>

    ${renderRelAssinaturasSection()}
    <div class="form-actions">
      <button class="btn-text" onclick="cancelarEncerramento()">Voltar</button>
      <button class="btn-primary" onclick="confirmarEncerrarPlantao()">Confirmar encerramento do plantão</button>
    </div>
  </div>`;
  setupRelSigCanvas();
}

async function confirmarEncerrarPlantao(){
  const plantao = getPlantaoAberto();
  if(!plantao) return;
  const updates = { status: 'Encerrada', assinaturas: { ...relAssinaturas } };
  try{
    await withOfflineTimeout(TYPES['ao'].ref.child(String(plantao.id)).update(updates));
    showToast('Plantão encerrado — protocolo '+plantao.protocolo);
  }catch(e){
    console.error(e);
    const merged = { ...plantao, ...updates };
    pendingOverlay['ao'][plantao.id] = { ...merged, pendingSync: true };
    queueWrite('ao', plantao.id, merged);
    showToast('Sem conexão — encerramento salvo neste aparelho e será sincronizado automaticamente.');
  }
  setPlantaoAberto(null);
  aoSubView = null;
  relAssinaturas = {};
  detailId = plantao.id; detailType = 'ao';
  setView('detail');
}

/* ---------- 5) Editar dados da guarnição de um plantão já existente ---------- */
function renderEditarPlantaoForm(){
  const app = document.getElementById('app');
  const fp = formPrefill || {};
  app.innerHTML = `
  <div class="card">
    <div class="edit-banner">
      <span>✏️ Editando dados da guarnição do plantão <strong>${fp.protocolo}</strong> — os atendimentos já registrados não são alterados aqui.</span>
      <button onclick="cancelEdit()">Cancelar edição</button>
    </div>
    <div class="section">
      <div class="section-head"><span class="section-num">A.O.</span><h2>Dados da guarnição</h2></div>
      <div class="grid grid-3">
        <div class="field"><label>Data</label><input type="date" id="ao_data" value="${esc(fp.data)}"></div>
        ${equipeLockedField('ao_equipe', fp.equipe || equipeAtual)}
        <div class="field"></div>
      </div>
      <div class="grid grid-2" style="margin-top:14px;">
        ${selFld('ao_viatura','Viatura (VTR)', VTRS, fp.viatura)}
        <div class="field"><label>Talão da viatura (do dia)</label><input type="text" id="ao_talao" placeholder="Ex: 001234" value="${esc(fp.talao)}"></div>
      </div>
      <div class="grid grid-3" style="margin-top:14px;">
        ${fld('ao_motorista','Nome do motorista', fp.motorista)}
        ${fld('ao_encarregado','Nome do encarregado', fp.encarregado)}
        ${fld('ao_auxiliar','Nome do auxiliar', fp.auxiliar)}
      </div>
    </div>
    <div class="section">
      <div class="section-head"><span class="section-num">02</span><h2>Responsável pelo registro</h2></div>
      <div class="grid grid-3">
        ${fld('ao_respNome','Nome do GCM responsável', fp.respNome)}
        ${fld('ao_respMat','Matrícula', fp.respMat, {voice:false})}
        ${selFld('ao_respGrad','Graduação / posto', GRADUACOES, fp.respGrad)}
      </div>
    </div>
    <div class="form-actions">
      <button class="btn-text" onclick="cancelEdit()">Cancelar edição</button>
      <button class="btn-primary" onclick="submitEdicaoPlantao()">Salvar alterações</button>
    </div>
  </div>`;
}

async function submitEdicaoPlantao(){
  const updates = {
    data: fieldVal2('ao_data'),
    equipe: fieldVal2('ao_equipe'), viatura: fieldVal2('ao_viatura'), talao: fieldVal2('ao_talao'),
    motorista: fieldVal2('ao_motorista'), encarregado: fieldVal2('ao_encarregado'), auxiliar: fieldVal2('ao_auxiliar'),
    respNome: fieldVal2('ao_respNome'), respMat: fieldVal2('ao_respMat'), respGrad: fieldVal2('ao_respGrad'),
    editado: true
  };
  const original = TYPES['ao'].arr().find(x=>x.id===editingId);
  const historicoEdicoes = (original?.historicoEdicoes)||[];
  historicoEdicoes.push({ em: new Date().toISOString(), por: updates.respNome || 'não informado', login: currentUser?.email || '—' });
  updates.historicoEdicoes = historicoEdicoes;
  try{
    await withOfflineTimeout(TYPES['ao'].ref.child(String(editingId)).update(updates));
    showToast('Dados da guarnição atualizados.');
  }catch(e){
    console.error(e);
    showToast('Sem conexão — as alterações serão sincronizadas quando a internet voltar.');
    queueWrite('ao', editingId, { ...original, ...updates });
    pendingOverlay['ao'][editingId] = { ...original, ...updates, pendingSync: true };
  }
  const savedId = editingId;
  editingType = null; editingId = null; formPrefill = null;
  detailId = savedId; detailType = 'ao';
  setView('detail');
}

/* ================= Relatório Diário ================= */
/* ================= Relatório Diário — abre no início do plantão, encerra no final =================
   Segue o mesmo modelo do A.O.: abre-se o relatório com os dados da guarnição assim que o plantão
   começa (fica com status "Aberto"), e só se preenche resumo/ocorrências/observações/responsável
   quando for encerrar o relatório, ao final do turno. */
function abrirAbaRel(){
  const rel = getRelAberto();
  if(rel){
    relSubView = null;
    editingType = null; editingId = null; formPrefill = null;
    setView('rel_form');
  } else {
    startNewForm('rel');
  }
}

function getRelAberto(){
  if(!relAbertoId) return null;
  const list = TYPES['rel'].arr(); // inclui registros ainda não sincronizados (offline)
  const r = list.find(x=>String(x.id)===String(relAbertoId));
  if(r && r.status!=='Encerrado') return r;
  if(list.length === 0) return null; // dados ainda carregando — não apaga o estado local
  setRelAberto(null);
  return null;
}

function setRelAberto(id){
  relAbertoId = id;
  relAbertoIdStore[currentUnit] = id;
  saveUnitScopedId('relAbertoId', currentUnit, id);
}

function renderRelForm(){
  if(editingType==='rel' && editingId){
    renderEditarRelForm();
    return;
  }
  const rel = getRelAberto();
  if(rel){
    if(relSubView === 'encerrar'){ renderEncerrarRelForm(rel); return; }
    renderRelAbertoView(rel);
    return;
  }
  renderNovoRelForm();
}

/* ---------- 1) Abrir o relatório diário (dados da guarnição, no início do plantão) ---------- */
function renderNovoRelForm(){
  const app = document.getElementById('app');
  const fp = {};
  app.innerHTML = `
  <div class="card">
    <div class="section">
      <div class="section-head"><span class="section-num">REL</span><h2>Abrir Relatório Diário</h2></div>
      <div class="section-hint">Preencha os dados da guarnição uma única vez, no início do plantão. O resumo das atividades, ocorrências e observações só precisam ser preenchidos quando for encerrar o relatório, ao final do turno.</div>
      <div class="grid grid-4">
        <div class="field"><label>Data</label><input type="date" id="rel_data" value="${esc(fp.data || new Date().toISOString().slice(0,10))}"></div>
        ${equipeLockedField('rel_equipe', fp.equipe || equipeAtual)}
        ${selFld('rel_viatura','Viatura (VTR)', VTRS, fp.viatura)}
        <div class="field"><label>Horário do turno</label><input type="text" id="rel_turno" placeholder="Ex: 07h às 19h" value="${esc(fp.turno)}"></div>
      </div>
      <div class="grid grid-4" style="margin-top:14px;">
        <div class="field"><label>Talão da viatura (do dia)</label><input type="text" id="rel_talao" placeholder="Ex: 001234" value="${esc(fp.talao)}"></div>
        ${fld('rel_motorista','Nome do motorista', fp.motorista)}
        ${fld('rel_encarregado','Nome do encarregado', fp.encarregado)}
        ${fld('rel_auxiliar','Nome do auxiliar', fp.auxiliar)}
      </div>
      <div class="grid grid-4" style="margin-top:14px;">
        <div class="field"><label>Km inicial do plantão</label><input type="text" id="rel_kmInicial" placeholder="Ex: 84.230 km" value="${esc(fp.kmInicial)}"></div>
      </div>
    </div>
    <div class="form-actions">
      <button class="btn-text" onclick="handleClear('rel')">Limpar formulário</button>
      <button class="btn-primary" onclick="submitAbrirRel()">Abrir relatório do plantão</button>
    </div>
  </div>`;
}

async function submitAbrirRel(){
  const data = fieldVal2('rel_data');
  if(!data){
    showToast('Preencha ao menos a data para abrir o relatório.');
    return;
  }
  const fields = {
    tipo: 'rel', status: 'Aberto',
    data, equipe: fieldVal2('rel_equipe'), viatura: fieldVal2('rel_viatura'), turno: fieldVal2('rel_turno'), talao: fieldVal2('rel_talao'),
    motorista: fieldVal2('rel_motorista'), encarregado: fieldVal2('rel_encarregado'), auxiliar: fieldVal2('rel_auxiliar'),
    kmInicial: fieldVal2('rel_kmInicial'), kmFinal: '',
    resumo: '', ocorrencias: '', observacoes: '',
    respNome: '', respMat: '', respGrad: '',
    anexos: []
  };
  await saveGeneric('rel', fields);
  if(detailType==='rel' && detailId){ setRelAberto(detailId); }
}

/* ---------- 2) Relatório em aberto: resumo da guarnição + opção de encerrar ---------- */
function renderRelAbertoView(rel){
  const app = document.getElementById('app');
  app.innerHTML = `
  <div class="card">
    <div class="section">
      <div class="section-head"><span class="section-num">REL</span><h2>Relatório em aberto — ${rel.protocolo}</h2></div>
      <div class="section-hint">${formatDateBR(rel.data)} · Equipe ${rel.equipe||'—'} · Viatura ${rel.viatura||'—'} · Turno ${rel.turno||'—'} · Motorista ${rel.motorista||'—'}${rel.kmInicial? ' · Km inicial '+rel.kmInicial : ''}</div>
      <div style="display:flex;gap:10px;flex-wrap:wrap;margin-top:14px;">
        <button class="btn-secondary" onclick="abrirEncerrarRel()">🔒 Encerrar relatório</button>
        <button class="btn-secondary" onclick="openDetail(${rel.id},'rel')">Ver ficha completa</button>
      </div>
    </div>
  </div>`;
}

function abrirEncerrarRel(){
  relSubView = 'encerrar';
  render();
}
function cancelarEncerramentoRel(){
  relSubView = null;
  render();
}

/* ---------- 3) Encerrar o relatório: resumo do dia, preenchido ao final do plantão ---------- */
function renderEncerrarRelForm(rel){
  const app = document.getElementById('app');
  relAssinaturas = { ...(rel.assinaturas||{}) };
  app.innerHTML = `
  <div class="card">
    <div class="section">
      <div class="section-head"><span class="section-num">REL</span><h2>Encerrar relatório — ${rel.protocolo}</h2></div>
      <div class="section-hint">Preencha o resumo do plantão antes de encerrar. Depois de encerrado, o relatório vira uma ficha única para impressão.</div>
    </div>
    <div class="section">
      <div class="section-head"><span class="section-num">01</span><h2>Km do plantão</h2></div>
      <div class="grid grid-4">
        <div class="field"><label>Km inicial do plantão</label><input type="text" id="rel_kmInicial" placeholder="Ex: 84.230 km" value="${esc(rel.kmInicial)}"></div>
        <div class="field"><label>Km final do plantão</label><input type="text" id="rel_kmFinal" placeholder="Ex: 84.280 km" value="${esc(rel.kmFinal)}"></div>
      </div>
    </div>
    <div class="section">
      <div class="section-head"><span class="section-num">02</span><h2>Resumo das atividades do dia</h2></div>
      ${fld('rel_resumo','Resumo', rel.resumo, {textarea:true, span:2})}
    </div>
    <div class="section">
      <div class="section-head"><span class="section-num">03</span><h2>Ocorrências atendidas / rondas realizadas</h2></div>
      ${fld('rel_ocorrencias','Descrição', rel.ocorrencias, {textarea:true, span:2})}
    </div>
    <div class="section">
      <div class="section-head"><span class="section-num">04</span><h2>Observações gerais</h2></div>
      ${fld('rel_observacoes','Observações', rel.observacoes, {textarea:true, span:2})}
    </div>
    <div class="section">
      <div class="section-head"><span class="section-num">05</span><h2>Anexos</h2></div>
      <div class="grid grid-1">${renderAnexosField('rel')}</div>
    </div>
    <div class="section">
      <div class="section-head"><span class="section-num">06</span><h2>Responsável pelo registro</h2></div>
      <div class="grid grid-3">
        ${fld('rel_respNome','Nome do GCM responsável', rel.respNome)}
        ${fld('rel_respMat','Matrícula', rel.respMat, {voice:false})}
        ${selFld('rel_respGrad','Graduação / posto', GRADUACOES, rel.respGrad)}
      </div>
      <div class="section-hint" style="margin-top:14px;">Ao confirmar o encerramento, o app gera automaticamente o código de fechamento do plantão e reúne A.O., B.O., Rondas e Vistorias desta mesma equipe e data em um único PDF, na aba "Fechamento" — não é preciso digitar nenhum código. O fechamento também fica salvo automaticamente na aba "📁 Arquivos", para consulta futura.</div>
    </div>
    ${renderRelAssinaturasSection()}
    <div class="form-actions">
      <button class="btn-text" onclick="cancelarEncerramentoRel()">Voltar</button>
      <button class="btn-primary" onclick="confirmarEncerrarRel()">Confirmar encerramento do relatório</button>
    </div>
  </div>`;
  setupRelSigCanvas();
}

async function confirmarEncerrarRel(){
  const rel = getRelAberto();
  if(!rel) return;
  const resumo = fieldVal2('rel_resumo');
  if(!resumo.trim()){
    showToast('Preencha ao menos o resumo do dia antes de encerrar.');
    return;
  }
  const numeroFechamento = gerarNumeroFechamentoPara(rel.equipe, fieldVal2('rel_data') || rel.data);
  const updates = {
    status: 'Encerrado',
    kmInicial: fieldVal2('rel_kmInicial'), kmFinal: fieldVal2('rel_kmFinal'),
    resumo, ocorrencias: fieldVal2('rel_ocorrencias'), observacoes: fieldVal2('rel_observacoes'),
    respNome: fieldVal2('rel_respNome'), respMat: fieldVal2('rel_respMat'), respGrad: fieldVal2('rel_respGrad'),
    anexos: (anexosState['rel']||[]).map(a=>({name:a.name, dataUrl:a.dataUrl})),
    assinaturas: { ...relAssinaturas },
    numeroFechamento
  };
  try{
    await withOfflineTimeout(TYPES['rel'].ref.child(String(rel.id)).update(updates));
    showToast('Relatório encerrado — protocolo '+rel.protocolo);
  }catch(e){
    console.error(e);
    const merged = { ...rel, ...updates };
    pendingOverlay['rel'][rel.id] = { ...merged, pendingSync: true };
    queueWrite('rel', rel.id, merged);
    showToast('Sem conexão — encerramento salvo neste aparelho e será sincronizado automaticamente.');
  }
  const relFinal = { ...rel, ...updates };
  const vinculados = await vincularDocumentosDoPlantao(relFinal, numeroFechamento);
  setRelAberto(null);
  relSubView = null;
  anexosState['rel'] = [];
  relAssinaturas = {};
  fechamentoNumeros = [numeroFechamento];
  recalcularFechamentoResultados();
  showToast('Fechamento '+numeroFechamento+' gerado — '+(vinculados+1)+' documento(s) reunido(s) neste plantão e salvos na aba Arquivos.');
  setView('fechamento');
}

/* Vincula automaticamente ao número de fechamento gerado todos os documentos
   (A.O., B.O., Ronda, Vistoria) da mesma equipe e mesma data do Relatório Diário
   que está sendo encerrado — dispensando a digitação manual de um código em cada aba. */
async function vincularDocumentosDoPlantao(rel, numeroFechamento){
  const equipe = (rel.equipe||'').trim().toLowerCase();
  const data = (rel.data||'').trim();
  if(!equipe || !data) return 0;
  let vinculados = 0;
  for(const type of ['ao','bo','vist','ronda']){
    const registros = TYPES[type].arr().filter(rec=>{
      const recEquipe = (rec.equipe||'').trim().toLowerCase();
      const recData = (rec.data||'').trim();
      return recEquipe===equipe && recData===data && rec.numeroFechamento !== numeroFechamento;
    });
    for(const rec of registros){
      try{
        await withOfflineTimeout(TYPES[type].ref.child(String(rec.id)).update({ numeroFechamento }));
      }catch(e){
        console.error(e);
        const merged = { ...rec, numeroFechamento, pendingSync: true };
        pendingOverlay[type][rec.id] = merged;
        queueWrite(type, rec.id, merged);
      }
      vinculados++;
    }
  }
  return vinculados;
}

/* ---------- 4) Editar dados de um relatório já existente (aberto ou encerrado) ---------- */
function renderEditarRelForm(){
  const app = document.getElementById('app');
  const fp = formPrefill || {};
  relAssinaturas = { ...(fp.assinaturas||{}) };
  app.innerHTML = `
  <div class="card">
    <div class="edit-banner">
      <span>✏️ Editando Relatório Diário <strong>${fp.protocolo}</strong> — as alterações serão salvas no mesmo registro.</span>
      <button onclick="cancelEdit()">Cancelar edição</button>
    </div>
    <div class="section">
      <div class="section-head"><span class="section-num">REL</span><h2>Relatório Diário</h2></div>
      <div class="grid grid-4">
        <div class="field"><label>Data</label><input type="date" id="rel_data" value="${esc(fp.data)}"></div>
        ${equipeLockedField('rel_equipe', fp.equipe || equipeAtual)}
        ${selFld('rel_viatura','Viatura (VTR)', VTRS, fp.viatura)}
        <div class="field"><label>Horário do turno</label><input type="text" id="rel_turno" placeholder="Ex: 07h às 19h" value="${esc(fp.turno)}"></div>
      </div>
      <div class="grid grid-4" style="margin-top:14px;">
        <div class="field"><label>Talão da viatura (do dia)</label><input type="text" id="rel_talao" placeholder="Ex: 001234" value="${esc(fp.talao)}"></div>
        ${fld('rel_motorista','Nome do motorista', fp.motorista)}
        ${fld('rel_encarregado','Nome do encarregado', fp.encarregado)}
        ${fld('rel_auxiliar','Nome do auxiliar', fp.auxiliar)}
      </div>
      <div class="grid grid-4" style="margin-top:14px;">
        <div class="field"><label>Km inicial do plantão</label><input type="text" id="rel_kmInicial" placeholder="Ex: 84.230 km" value="${esc(fp.kmInicial)}"></div>
        <div class="field"><label>Km final do plantão</label><input type="text" id="rel_kmFinal" placeholder="Ex: 84.280 km" value="${esc(fp.kmFinal)}"></div>
      </div>
    </div>
    <div class="section">
      <div class="section-head"><span class="section-num">02</span><h2>Resumo das atividades do dia</h2></div>
      ${fld('rel_resumo','Resumo', fp.resumo, {textarea:true, span:2})}
    </div>
    <div class="section">
      <div class="section-head"><span class="section-num">03</span><h2>Ocorrências atendidas / rondas realizadas</h2></div>
      ${fld('rel_ocorrencias','Descrição', fp.ocorrencias, {textarea:true, span:2})}
    </div>
    <div class="section">
      <div class="section-head"><span class="section-num">04</span><h2>Observações gerais</h2></div>
      ${fld('rel_observacoes','Observações', fp.observacoes, {textarea:true, span:2})}
    </div>
    <div class="section">
      <div class="section-head"><span class="section-num">05</span><h2>Anexos</h2></div>
      <div class="grid grid-1">${renderAnexosField('rel')}</div>
    </div>
    <div class="section">
      <div class="section-head"><span class="section-num">06</span><h2>Responsável pelo registro</h2></div>
      <div class="grid grid-3">
        ${fld('rel_respNome','Nome do GCM responsável', fp.respNome)}
        ${fld('rel_respMat','Matrícula', fp.respMat, {voice:false})}
        ${selFld('rel_respGrad','Graduação / posto', GRADUACOES, fp.respGrad)}
      </div>
    </div>
    ${renderRelAssinaturasSection()}
    <div class="form-actions">
      <button class="btn-text" onclick="cancelEdit()">Cancelar edição</button>
      <button class="btn-primary" onclick="submitRel()">Salvar alterações</button>
    </div>
  </div>`;
  setupRelSigCanvas();
}

async function submitRel(){
  const data = fieldVal2('rel_data');
  const resumo = fieldVal2('rel_resumo');
  if(!data || !resumo.trim()){
    showToast('Preencha ao menos a data e o resumo do dia.');
    return;
  }
  const fp = (editingType==='rel' && formPrefill) || {};
  const fields = {
    data, equipe: fieldVal2('rel_equipe'), viatura: fieldVal2('rel_viatura'), turno: fieldVal2('rel_turno'), talao: fieldVal2('rel_talao'),
    motorista: fieldVal2('rel_motorista'), encarregado: fieldVal2('rel_encarregado'), auxiliar: fieldVal2('rel_auxiliar'),
    kmInicial: fieldVal2('rel_kmInicial'), kmFinal: fieldVal2('rel_kmFinal'),
    resumo, ocorrencias: fieldVal2('rel_ocorrencias'), observacoes: fieldVal2('rel_observacoes'),
    respNome: fieldVal2('rel_respNome'), respMat: fieldVal2('rel_respMat'), respGrad: fieldVal2('rel_respGrad'),
    anexos: (anexosState['rel']||[]).map(a=>({name:a.name, dataUrl:a.dataUrl})),
    assinaturas: { ...relAssinaturas },
    numeroFechamento: fp.numeroFechamento || ''
  };
  await saveGeneric('rel', fields);
  relAssinaturas = {};
}

/* ================= Vistoria de Vtr ================= */
function renderVistForm(){
  const app = document.getElementById('app');
  const fp = (editingType==='vist' && formPrefill) || {};
  const checklist = fp.checklist || {};
  relAssinaturas = { ...(fp.assinaturas||{}) };
  app.innerHTML = `
  <div class="card">
    ${editingType==='vist' && editingId ? `
      <div class="edit-banner">
        <span>✏️ Editando Vistoria de Vtr <strong>${fp.protocolo}</strong> — as alterações serão salvas no mesmo registro.</span>
        <button onclick="cancelEdit()">Cancelar edição</button>
      </div>` : ''}
    <div class="section">
      <div class="section-head"><span class="section-num">VIST</span><h2>Vistoria de Viatura (Vtr)</h2></div>
      <div class="grid grid-4">
        <div class="field"><label>Data</label><input type="date" id="vist_data" value="${esc(fp.data)}"></div>
        <div class="field"><label>Hora</label><input type="text" inputmode="numeric" pattern="[0-9]{2}:[0-9]{2}" maxlength="5" placeholder="HH:MM" class="time-input" id="vist_hora" value="${esc(fp.hora)}"></div>
        ${selFld('vist_vtr','Viatura (VTR)', VTRS, fp.vtr)}
        ${equipeLockedField('vist_equipe', fp.equipe || equipeAtual)}
      </div>
      <div class="grid grid-3" style="margin-top:14px;">
        ${fld('vist_motorista','Nome do motorista', fp.motorista)}
        ${fld('vist_encarregado','Nome do encarregado', fp.encarregado)}
        ${fld('vist_auxiliar','Nome do auxiliar', fp.auxiliar)}
      </div>
      <div class="grid grid-3" style="margin-top:14px;">
        <div class="field"><label>Km de abastecimento</label><input type="text" id="vist_km" placeholder="Ex: 84.230 km" value="${esc(fp.km)}"></div>
        ${selFld('vist_tipoCombustivel','Tipo de combustível', ['Etanol','Gasolina','Diesel S-10'], fp.tipoCombustivel)}
        ${selFld('vist_combustivel','Nível de combustível', ['Cheio','3/4','1/2','1/4','Reserva'], fp.combustivel)}
      </div>
    </div>
    <div class="section">
      <div class="section-head"><span class="section-num">02</span><h2>Checklist de itens</h2></div>
      <div class="grid grid-2">
        ${CHECK_ITENS.map(it=>selFld('vist_check_'+it.id, it.label, ['Conforme','Não conforme','N/A'], checklist[it.id])).join('')}
      </div>
    </div>
    <div class="section">
      <div class="section-head"><span class="section-num">03</span><h2>Avarias / danos encontrados</h2></div>
      ${fld('vist_avarias','Descrição das avarias', fp.avarias, {textarea:true, span:2})}
    </div>
    <div class="section">
      <div class="section-head"><span class="section-num">04</span><h2>Croqui do veículo</h2></div>
      <div class="grid grid-1">${renderCroquiField('vist')}</div>
    </div>
    <div class="section">
      <div class="section-head"><span class="section-num">05</span><h2>Anexos</h2></div>
      <div class="grid grid-1">${renderAnexosField('vist')}</div>
    </div>
    <div class="section">
      <div class="section-head"><span class="section-num">06</span><h2>Responsável pela vistoria</h2></div>
      <div class="grid grid-3">
        ${fld('vist_respNome','Nome do GCM responsável', fp.respNome)}
        ${fld('vist_respMat','Matrícula', fp.respMat, {voice:false})}
        ${selFld('vist_respGrad','Graduação / posto', GRADUACOES, fp.respGrad)}
      </div>
    </div>

    ${renderRelAssinaturasSection()}
    <div class="form-actions">
      <button class="btn-text" onclick="handleClear('vist')">${editingType==='vist'&&editingId?'Cancelar edição':'Limpar formulário'}</button>
      <button class="btn-primary" onclick="submitVist()">${editingType==='vist'&&editingId?'Salvar alterações':'Registrar vistoria'}</button>
    </div>
  </div>`;
  drawAllCroquiCanvases('vist');
  setupRelSigCanvas();
}

async function submitVist(){
  const data = fieldVal2('vist_data');
  const vtr = fieldVal2('vist_vtr');
  if(!data || !vtr){
    showToast('Preencha ao menos a data e a viatura da vistoria.');
    return;
  }
  const checklist = {};
  CHECK_ITENS.forEach(it => checklist[it.id] = fieldVal2('vist_check_'+it.id));
  const fp = (editingType==='vist' && formPrefill) || {};
  const numeroFechamento = fp.numeroFechamento || '';
  const fields = {
    data, hora: fieldVal2('vist_hora'), vtr, equipe: fieldVal2('vist_equipe'),
    motorista: fieldVal2('vist_motorista'), encarregado: fieldVal2('vist_encarregado'), auxiliar: fieldVal2('vist_auxiliar'),
    km: fieldVal2('vist_km'), tipoCombustivel: fieldVal2('vist_tipoCombustivel'), combustivel: fieldVal2('vist_combustivel'), checklist,
    avarias: fieldVal2('vist_avarias'),
    respNome: fieldVal2('vist_respNome'), respMat: fieldVal2('vist_respMat'), respGrad: fieldVal2('vist_respGrad'),
    croqui: getCroquiFlattened('vist'), anexos: (anexosState['vist']||[]).map(a=>({name:a.name, dataUrl:a.dataUrl})),
    assinaturas: { ...relAssinaturas },
    numeroFechamento
  };
  await saveGeneric('vist', fields);
  relAssinaturas = {};
}

/* ================= Rascunho automático e silencioso da Ronda Predeterminada =================
   Diferente do sistema de rascunho geral acima (que foi desativado a pedido do usuário por
   mostrar avisos na tela), este aqui é específico da Ronda Predeterminada e funciona 100%
   em silêncio: nenhum toast, nenhum aviso, nenhuma pergunta. Enquanto a pessoa marca locais
   na Ronda Predeterminada, o app vai guardando automaticamente (só neste aparelho) tudo o que
   já foi preenchido. Se o app fechar, a pessoa sair sem querer, ou faltar internet antes de
   apertar "Salvar e continuar depois" ou "Encerrar ronda", da próxima vez que a aba "Ronda
   Predeterminada" for aberta o app já entra direto no formulário com tudo restaurado
   exatamente de onde parou — sem tela intermediária, sem precisar ir atrás do registro na aba
   "Registro". O mesmo vale mesmo depois de já ter clicado em "Salvar e continuar depois" (que
   registra de verdade no banco, mas mantém a ronda com status "Aberta"): a aba "Ronda
   Predeterminada" também abre esse mesmo registro em aberto direto para continuar. Só quando
   a pessoa clica em "Encerrar ronda" (fim do plantão) é que a ronda passa a status "Encerrada"
   e a aba volta a abrir um formulário novo e em branco na próxima vez. O rascunho local é
   apagado assim que a ronda é realmente registrada, ou se a pessoa pedir para descartá-lo. */
function rondaDraftKey(unit){ return 'gcm_ronda_draft_'+unit; }

// Descobre, direto no DOM, quais categorias (regiões / Ronda Extra) já têm algum dado
// preenchido (local marcado, horário, anotação, visto ou nome de local extra) — mesmo que
// a categoria tenha sido desmarcada no filtro de regiões nesse meio-tempo. Isso é o que
// garante que desmarcar uma região no filtro (ou trocar para outra) nunca descarta o que
// já foi preenchido nela: tanto o rascunho automático quanto o registro final passam a
// sempre incluir essas categorias, ativas no filtro ou não.
function categoriasRondaComDados(){
  const comDados = new Set();
  document.querySelectorAll('.ronda-cat-section').forEach(sec => {
    const cat = sec.getAttribute('data-categoria');
    if(!cat) return;
    let temDado = false;
    sec.querySelectorAll('.ronda-row').forEach(row => {
      if(temDado) return;
      const m = (row.id||'').match(/^ronda_row_(\d+)$/);
      const locId = m ? Number(m[1]) : null;
      const chk = row.querySelector('[id^="ronda_check_"]');
      const hora = row.querySelector('[id^="ronda_hora_"]');
      const nota = row.querySelector('[id^="ronda_nota_"]');
      const nome = row.querySelector('[id^="ronda_extra_nome_"]');
      if(chk && chk.checked) temDado = true;
      else if(hora && hora.value && hora.value.trim()) temDado = true;
      else if(nota && nota.value && nota.value.trim()) temDado = true;
      else if(nome && nome.value && nome.value.trim()) temDado = true;
      else if(locId!=null && rondaAssinaturas[locId]) temDado = true;
    });
    if(temDado) comDados.add(cat);
  });
  return comDados;
}

function coletarEstadoRondaAtual(){
  const campos = {};
  document.querySelectorAll('#app [id]').forEach(el=>{
    if(!el.id) return;
    if(el.tagName==='INPUT' || el.tagName==='TEXTAREA' || el.tagName==='SELECT'){
      campos[el.id] = (el.type==='checkbox'||el.type==='radio') ? el.checked : el.value;
    }
  });
  // Une as regiões ativas no filtro com quaisquer outras que já tenham dado preenchido,
  // mesmo que tenham sido desmarcadas do filtro — para o rascunho nunca "esquecer" delas.
  const regioes = [...new Set([...rondaRegioesAtivas, ...categoriasRondaComDados()])];
  return {
    campos,
    regioes,
    extraItens: rondaExtraItens.map(it=>({ ...it })),
    assinaturas: { ...rondaAssinaturas },
    relAssinaturas: { ...relAssinaturas },
    salvoEm: new Date().toISOString()
  };
}

function rondaRascunhoTemProgresso(estado){
  if(!estado || !(estado.regioes||[]).length) return false;
  const campos = estado.campos || {};
  const algumMarcado = Object.entries(campos).some(([id,val])=>{
    if(id.startsWith('ronda_check_')) return !!val;
    if(id.startsWith('ronda_hora_') || id.startsWith('ronda_nota_')) return !!(val && String(val).trim());
    return false;
  });
  const algumExtraComNome = (estado.extraItens||[]).some(it => !!(campos['ronda_extra_nome_'+it.id] && String(campos['ronda_extra_nome_'+it.id]).trim()));
  const algumaAssinatura = Object.keys(estado.assinaturas||{}).length > 0;
  return algumMarcado || algumExtraComNome || algumaAssinatura;
}

function salvarRascunhoRondaSilencioso(){
  if(currentView!=='ronda_form') return;
  if(editingType==='ronda' && editingId) return; // editar um registro já salvo não mexe no rascunho automático de ronda nova
  try{
    const estado = coletarEstadoRondaAtual();
    if(rondaRascunhoTemProgresso(estado)) localStorage.setItem(rondaDraftKey(currentUnit), JSON.stringify(estado));
    else localStorage.removeItem(rondaDraftKey(currentUnit));
  }catch(e){}
}

function lerRascunhoRondaSilencioso(unit){
  try{
    const raw = localStorage.getItem(rondaDraftKey(unit));
    if(!raw) return null;
    const estado = JSON.parse(raw);
    return rondaRascunhoTemProgresso(estado) ? estado : null;
  }catch(e){ return null; }
}

function descartarRascunhoRondaSilencioso(unit){
  try{ localStorage.removeItem(rondaDraftKey(unit)); }catch(e){}
}

function iniciarAutoSaveRonda(){
  let rondaAutoSaveTimer = null;
  document.addEventListener('input', function(e){
    if(currentView!=='ronda_form') return;
    if(!e.target.closest || !e.target.closest('#app')) return;
    clearTimeout(rondaAutoSaveTimer);
    rondaAutoSaveTimer = setTimeout(salvarRascunhoRondaSilencioso, 700);
  });
  document.addEventListener('change', function(e){
    if(currentView!=='ronda_form') return;
    if(!e.target.closest || !e.target.closest('#app')) return;
    salvarRascunhoRondaSilencioso();
  });
  document.addEventListener('visibilitychange', function(){
    if(document.visibilityState==='hidden') salvarRascunhoRondaSilencioso();
  });
  window.addEventListener('pagehide', salvarRascunhoRondaSilencioso);
  window.addEventListener('beforeunload', salvarRascunhoRondaSilencioso);
  setInterval(function(){ if(currentView==='ronda_form') salvarRascunhoRondaSilencioso(); }, 15000);
}

/* ---- Aba "Ronda Predeterminada" — abre direto a ronda em andamento (se houver) para continuar
   as marcações, exatamente de onde parou, sem passar por uma tela intermediária. A ordem de
   prioridade é: 1) rascunho local não sincronizado (o que estava sendo digitado quando saiu sem
   registrar); 2) uma ronda já registrada nesta unidade que ainda não foi encerrada (ex.: já
   clicou em "Salvar e continuar depois" mais cedo no plantão); 3) começa um formulário novo. ---- */
function abrirAbaRonda(){
  const draft = lerRascunhoRondaSilencioso(currentUnit);
  if(draft){ continuarRondaEmAndamento(draft); return; }
  const aberta = getRondaAberta();
  if(aberta){ openEditGeneric(aberta.id, 'ronda'); showToast('Continuando a ronda em andamento — nada foi perdido.'); return; }
  startNewForm('ronda');
}

/* Procura, entre as rondas já registradas nesta unidade, uma que ainda esteja em andamento
   (status diferente de "Encerrada"), dentro do prazo normal de edição e da mesma equipe do
   login atual — exatamente os mesmos critérios usados para permitir editar/excluir qualquer
   outro registro. Retorna a mais recente encontrada, ou null se não houver nenhuma. */
function getRondaAberta(){
  const candidatas = TYPES['ronda'].arr().filter(r => r.status !== 'Encerrada' && podeMexerNoRegistro(r));
  if(!candidatas.length) return null;
  candidatas.sort((a,b) => (b.criadoTs||0) - (a.criadoTs||0));
  return candidatas[0];
}

function continuarRondaEmAndamento(draftParam){
  const draft = draftParam || lerRascunhoRondaSilencioso(currentUnit);
  if(!draft) return;
  editingType = null; editingId = null; formPrefill = null;
  quickPrefillType = null; quickPrefillData = null;
  rondaRegioesAtivas = new Set(draft.regioes || []);
  rondaExtraItens = (draft.extraItens || []).map(it => ({ ...it }));
  rondaExtraSeq = rondaExtraItens.reduce((max,it)=>Math.max(max, it.id-900000), 0);
  rondaAssinaturas = { ...(draft.assinaturas||{}) };
  relAssinaturas = { ...(draft.relAssinaturas||{}) };
  rondaContinuandoDeRascunho = true;
  rondaPreservarEstadoAoRenderizar = true;
  currentView = 'ronda_form';
  ['tab_ao','tab_bo','tab_equipe','tab_rel','tab_vist','tab_ronda','tab_fechamento','tab_arquivos','tab_antecedentes','tab_list'].forEach(id=>{
    const el = document.getElementById(id);
    if(el) el.classList.toggle('active', id==='tab_ronda');
  });
  render();
  setTimeout(()=>{
    Object.entries(draft.campos||{}).forEach(([id,val])=>{
      const el = document.getElementById(id);
      if(!el) return;
      if(el.type==='checkbox' || el.type==='radio') el.checked = !!val;
      else el.value = val;
    });
    applyRondaFiltros();
  }, 0);
  showToast('Continuando a ronda de onde você parou.');
}

/* Descarta a ronda em andamento (chamado a partir do próprio formulário, ver banner em
   renderRondaForm) e começa uma ronda nova em branco. */
function descartarRondaAndamento(){
  if(!confirm('Descartar esta ronda em andamento? Tudo o que foi marcado até agora será perdido.')) return;
  descartarRascunhoRondaSilencioso(currentUnit);
  showToast('Rascunho descartado.');
  startNewForm('ronda');
}

/* ================= Ronda Predeterminada (checklist de próprios públicos) ================= */
function renderRondaForm(){
  const app = document.getElementById('app');
  const fp = (editingType==='ronda' && formPrefill) || {};
  const itensPrefill = {};
  (fp.itens||[]).forEach(it => { itensPrefill[it.id] = it; });

  // Se estivermos retomando um rascunho salvo automaticamente (aba "Ronda Predeterminada em
  // Andamento"), rondaRegioesAtivas, rondaExtraItens e rondaAssinaturas já foram montados por
  // continuarRondaEmAndamento() logo antes desta função ser chamada — não zerar nada aqui.
  const continuandoRascunho = rondaPreservarEstadoAoRenderizar;
  rondaPreservarEstadoAoRenderizar = false;

  if(editingType==='ronda' && editingId){
    // Editando um registro já salvo: reconstrói as regiões, a Ronda Extra e as assinaturas a partir dele.
    rondaAssinaturas = {};
    (fp.itens||[]).forEach(it => { if(it.assinatura) rondaAssinaturas[it.id] = it.assinatura; });
    relAssinaturas = { ...(fp.assinaturas||{}) };
    const categoriasDoRegistro = [...new Set((fp.itens||[]).map(it => it.categoria))];
    rondaRegioesAtivas = new Set(categoriasDoRegistro);
    if(categoriasDoRegistro.includes('Ronda Extra')){
      rondaExtraItens = (fp.itens||[]).filter(it => it.categoria==='Ronda Extra').map(it => ({ id: it.id, nome: it.nome }));
      rondaExtraSeq = rondaExtraItens.reduce((max,it)=>Math.max(max, it.id-900000), 0);
    } else {
      rondaExtraItens = [];
      rondaExtraSeq = 0;
    }
  } else if(!continuandoRascunho){
    // Formulário novo, sem rascunho para retomar: começa em branco.
    rondaAssinaturas = {};
    relAssinaturas = {};
    rondaRegioesAtivas = new Set();
    rondaExtraItens = [];
    rondaExtraSeq = 0;
  }
  // (quando continuandoRascunho é true, rondaAssinaturas/relAssinaturas/rondaRegioesAtivas/
  // rondaExtraItens já vieram prontos de continuarRondaEmAndamento — mantém como estão)

  const categorias = [...new Set(LOCAIS_RONDA.map(l=>l.categoria))].filter(c=>c.startsWith('Região ') || c.startsWith('Geral '));
  categorias.push('Ronda Extra');

  app.innerHTML = `
  <div class="card">
    ${editingType==='ronda' && editingId ? (fp.status !== 'Encerrada' ? `
      <div class="edit-banner">
        <span>🔄 Esta ronda (<strong>${fp.protocolo}</strong>) ainda está em andamento — ainda não foi encerrada. Continue marcando os locais que faltam e, no final do plantão, toque em "Encerrar ronda".</span>
        <button onclick="cancelEdit()">Sair sem alterar</button>
      </div>` : `
      <div class="edit-banner">
        <span>✏️ Editando Ronda Predeterminada <strong>${fp.protocolo}</strong> — as alterações serão salvas no mesmo registro.</span>
        <button onclick="cancelEdit()">Cancelar edição</button>
      </div>`) : ''}
    ${rondaContinuandoDeRascunho ? `
      <div class="edit-banner">
        <span>🔄 Continuando a ronda em andamento — o que já foi marcado foi restaurado automaticamente. Continue marcando os locais e, no final do plantão, finalize e salve no registro.</span>
        <button onclick="descartarRondaAndamento()">Descartar e iniciar nova</button>
      </div>` : ''}
    <div class="section">
      <div class="section-head"><span class="section-num">RONDA</span><h2>Ronda Predeterminada — Próprios Públicos Municipais</h2></div>
      <p class="section-hint">Escolha a região da ronda, marque cada local visitado, anote o horário da passagem e dê o visto na tela do celular. Ao tocar em outra região (ou na Ronda Extra), a anterior é desmarcada automaticamente — mas nada do que já foi marcado nela se perde, e tudo entra junto no mesmo registro.</p>
      <div class="grid grid-4">
        <div class="field"><label>Data</label><input type="date" id="ronda_data" value="${esc(fp.data) || new Date().toISOString().slice(0,10)}"></div>
        ${equipeLockedField('ronda_equipe', fp.equipe || equipeAtual)}
        ${selFld('ronda_viatura','Viatura (VTR)', VTRS, fp.viatura)}
        <div class="field"><label>Turno</label><input type="text" id="ronda_turno" placeholder="Ex: 07h às 19h" value="${esc(fp.turno)}"></div>
      </div>
      <div class="grid grid-4" style="margin-top:14px;">
        <div class="field"><label>Talão da viatura (do dia)</label><input type="text" id="ronda_talao" placeholder="Ex: 001234" value="${esc(fp.talao)}"></div>
        ${fld('ronda_motorista','Nome do motorista', fp.motorista)}
        ${fld('ronda_encarregado','Nome do encarregado', fp.encarregado)}
        ${fld('ronda_auxiliar','Nome do auxiliar', fp.auxiliar)}
      </div>
    </div>


    <div class="section" style="padding-bottom:14px;">
      <div class="field">
        <label>Região da ronda</label>
        <div class="ronda-filtro-bar" id="ronda_filtro_bar">
          ${categorias.map(c => `
            <button type="button" class="ronda-filtro-btn ${rondaRegioesAtivas.has(c)?'active':''}" data-filtro="${esc(c)}" onclick="toggleRondaRegiao('${esc(c)}')">${esc(c)}</button>
          `).join('')}
        </div>
      </div>
      <div class="field" id="ronda_search_wrap_outer" style="margin-top:14px;display:${[...rondaRegioesAtivas].some(c=>c!=='Ronda Extra')?'':'none'};">
        <label>Buscar local nas regiões marcadas</label>
        <div class="ronda-search-wrap">
          <span class="ronda-search-icon">🔎</span>
          <input type="text" id="ronda_search" placeholder="Digite o nome do local (ex: EMEI, praça, UBS...)" oninput="filterRondaLocais()" autocomplete="off">
        </div>
        <div class="ronda-search-count" id="ronda_search_count"></div>
      </div>
      <div class="section-hint" id="ronda_no_region_hint" style="margin-top:10px;display:${rondaRegioesAtivas.size?'none':''};">Escolha uma região acima para ver e marcar os locais dela.</div>
    </div>

    ${categorias.map((cat, ci) => `
      <div class="section ronda-cat-section" id="ronda_cat_${ci}" data-categoria="${esc(cat)}" style="display:${rondaRegioesAtivas.has(cat)?'':'none'};">
        <div class="section-head"><span class="section-num">${String(ci+1).padStart(2,'0')}</span><h2>${cat}</h2></div>
        ${cat === 'Ronda Extra' ? `<p class="section-hint">Adicione aqui locais que a viatura patrulhou e que não estão nas listas pré-determinadas. Preencha o nome do local, marque como visitado, anote o horário e dê o visto.</p>` : ''}
        <div class="ronda-list" id="${cat==='Ronda Extra' ? 'ronda_extra_list' : ''}">
          ${cat === 'Ronda Extra'
            ? rondaExtraItens.map(it => rondaExtraRowHTML(it, itensPrefill[it.id]||{})).join('')
            : LOCAIS_RONDA.filter(l=>l.categoria===cat).map(loc => {
                const it = itensPrefill[loc.id] || {};
                return `
                <div class="ronda-row" id="ronda_row_${loc.id}" data-nome="${esc((loc.nome+' '+(loc.endereco||'')).toLowerCase())}">
                  <div class="ronda-row-top">
                    <label class="ronda-check">
                      <input type="checkbox" id="ronda_check_${loc.id}" ${it.checked?'checked':''}>
                    </label>
                    <div class="ronda-info">
                      <div class="ronda-nome">${esc(loc.nome)}</div>
                      <div class="ronda-end">${esc(loc.endereco||'')}</div>
                    </div>
                    <div class="ronda-hora">
                      <label style="margin-bottom:3px;">Horário</label>
                      <input type="text" inputmode="numeric" pattern="[0-9]{2}:[0-9]{2}" maxlength="5" placeholder="HH:MM" class="time-input" id="ronda_hora_${loc.id}" value="${esc(it.horario||'')}">
                    </div>
                    <div class="ronda-sig" id="ronda_sigwrap_${loc.id}">
                      ${sigWrapperHTML(loc.id)}
                    </div>
                  </div>
                  <div class="ronda-nota-row">
                    <input type="text" id="ronda_nota_${loc.id}" placeholder="Anotação sobre este local (opcional)" value="${esc(it.nota||'')}">
                    ${micIconBtn('ronda_nota_'+loc.id)}
                  </div>
                </div>`;
              }).join('')
          }
        </div>
        ${cat === 'Ronda Extra' ? `<button type="button" class="btn-secondary" style="margin-top:10px;" onclick="addRondaExtraItem()">➕ Adicionar local</button>` : ''}
      </div>
    `).join('')}

    <div class="section">
      <div class="section-head"><span class="section-num">DESC</span><h2>Descrição da ronda</h2></div>
      <p class="section-hint">Confirme aqui que a ronda foi realizada e descreva qualquer avaria, anormalidade ou ocorrência observada nos locais visitados. Pode ditar por voz.</p>
      <div class="grid grid-1">
        ${fld('ronda_descricao','Descrição / avarias encontradas / observações', fp.descricao, {textarea:true, span:2, placeholder:'Ex: Ronda realizada normalmente em todos os locais, sem anormalidades. / Constatada avaria no portão da EMEI X, foto anexada ao relatório diário.'})}
      </div>
    </div>
    <div class="section">
      <div class="section-head"><span class="section-num">RESP</span><h2>Responsável pelo registro</h2></div>
      <div class="grid grid-3">
        ${fld('ronda_respNome','Nome do GCM responsável', fp.respNome)}
        ${fld('ronda_respMat','Matrícula', fp.respMat, {voice:false})}
        ${selFld('ronda_respGrad','Graduação / posto', GRADUACOES, fp.respGrad)}
      </div>
    </div>
    ${renderRelAssinaturasSection()}
    <div class="form-actions">
      <button class="btn-text" onclick="handleClear('ronda')">${editingType==='ronda'&&editingId?'Cancelar edição':'Limpar formulário'}</button>
      ${(editingType==='ronda' && editingId && fp.status==='Encerrada') ? `
        <button class="btn-primary" onclick="submitRonda(true)">Salvar alterações</button>
      ` : `
        <button class="btn-secondary" onclick="submitRonda(false)">💾 Salvar e continuar depois</button>
        <button class="btn-primary" onclick="submitRonda(true)">🏁 Encerrar ronda</button>
      `}
    </div>
  </div>
  <div class="sig-modal-overlay" id="sigModalOverlay" style="display:none;">
    <div class="sig-modal">
      <div class="sig-modal-head">
        <strong id="sigModalTitle">Visto</strong>
        <span style="font-size:12px;color:var(--text-soft);">Assine com o dedo ou o mouse</span>
      </div>
      <canvas id="sigCanvas" width="520" height="220"></canvas>
      <div class="sig-modal-actions">
        <button type="button" class="btn-text" onclick="fecharModalAssinatura()">Cancelar</button>
        <button type="button" class="btn-secondary" onclick="limparCanvasAssinatura()">Limpar</button>
        <button type="button" class="btn-primary" onclick="salvarAssinatura()">Salvar visto</button>
      </div>
    </div>
  </div>
  `;
  setupSigCanvas();
  setupRelSigCanvas();
}

function filterRondaLocais(){
  applyRondaFiltros();
}

function toggleRondaRegiao(cat){
  // Seleção única: marcar uma região (ou a Ronda Extra) desmarca automaticamente qualquer
  // outra que estivesse ativa — só uma fica visível/marcada por vez. Tocar novamente na que
  // já está sozinha ativa a desmarca, sem deixar nenhuma selecionada.
  // Como as seções de todas as categorias continuam no DOM (só ficam escondidas), trocar de
  // região nunca apaga o que já foi preenchido nela: o botão só controla a exibição, e
  // submitRonda()/coletarEstadoRondaAtual() sempre recuperam qualquer categoria com dado
  // preenchido, mesmo que ela esteja desmarcada aqui.
  const eraApenasEssa = rondaRegioesAtivas.size===1 && rondaRegioesAtivas.has(cat);
  const anteriores = [...rondaRegioesAtivas].filter(c=>c!==cat);
  rondaRegioesAtivas = eraApenasEssa ? new Set() : new Set([cat]);
  const dadosAnteriores = categoriasRondaComDados();
  anteriores.forEach(c => {
    if(dadosAnteriores.has(c)){
      showToast(c==='Ronda Extra' ? 'Os locais da Ronda Extra continuam salvos e serão incluídos no registro.' : `Os locais já marcados em ${c} continuam salvos e serão incluídos no registro.`);
    }
  });
  document.querySelectorAll('#ronda_filtro_bar .ronda-filtro-btn').forEach(btn => {
    btn.classList.toggle('active', rondaRegioesAtivas.has(btn.getAttribute('data-filtro')));
  });
  const searchWrap = document.getElementById('ronda_search_wrap_outer');
  const hint = document.getElementById('ronda_no_region_hint');
  const temRegiaoComLista = [...rondaRegioesAtivas].some(c=>c!=='Ronda Extra');
  if(searchWrap) searchWrap.style.display = temRegiaoComLista ? '' : 'none';
  if(hint) hint.style.display = rondaRegioesAtivas.size ? 'none' : '';
  applyRondaFiltros();
  salvarRascunhoRondaSilencioso();
}

function applyRondaFiltros(){
  const q = (document.getElementById('ronda_search')?.value || '').toLowerCase().trim();
  let visiveis = 0;
  let totalConsiderado = 0;
  document.querySelectorAll('.ronda-cat-section').forEach(sec => {
    const cat = sec.getAttribute('data-categoria');
    const catMatch = rondaRegioesAtivas.has(cat);
    if(!catMatch){
      sec.style.display = 'none';
      return;
    }
    if(cat === 'Ronda Extra'){
      sec.style.display = '';
      return;
    }
    totalConsiderado += LOCAIS_RONDA.filter(l=>l.categoria===cat).length;
    let anyVisible = false;
    sec.querySelectorAll('.ronda-row').forEach(row => {
      const match = !q || (row.getAttribute('data-nome')||'').includes(q);
      row.style.display = match ? '' : 'none';
      if(match){ anyVisible = true; visiveis++; }
    });
    sec.style.display = (anyVisible || !q) ? '' : 'none';
  });
  const countEl = document.getElementById('ronda_search_count');
  if(countEl) countEl.textContent = q ? `${visiveis} de ${totalConsiderado} locais encontrados` : '';
}

function rondaExtraRowHTML(it, pre){
  pre = pre || {};
  return `
  <div class="ronda-row" id="ronda_row_${it.id}">
    <div class="ronda-row-top">
      <label class="ronda-check">
        <input type="checkbox" id="ronda_check_${it.id}" ${pre.checked?'checked':''}>
      </label>
      <div class="ronda-info">
        <input type="text" id="ronda_extra_nome_${it.id}" placeholder="Nome do local" value="${esc(it.nome||pre.nome||'')}" style="font-weight:700;width:100%;border:1px solid var(--line);border-radius:8px;padding:8px 10px;font-size:14.5px;">
      </div>
      <div class="ronda-hora">
        <label style="margin-bottom:3px;">Horário</label>
        <input type="text" inputmode="numeric" pattern="[0-9]{2}:[0-9]{2}" maxlength="5" placeholder="HH:MM" class="time-input" id="ronda_hora_${it.id}" value="${esc(pre.horario||'')}">
      </div>
      <div class="ronda-sig" id="ronda_sigwrap_${it.id}">
        ${sigWrapperHTML(it.id)}
      </div>
    </div>
    <div class="ronda-nota-row">
      <input type="text" id="ronda_nota_${it.id}" placeholder="Anotação sobre este local (opcional)" value="${esc(pre.nota||'')}">
      ${micIconBtn('ronda_nota_'+it.id)}
      <button type="button" class="btn-text" style="color:var(--crimson);" onclick="removerRondaExtraItem(${it.id})">remover local</button>
    </div>
  </div>`;
}

function addRondaExtraItem(){
  rondaExtraSeq += 1;
  const id = 900000 + rondaExtraSeq;
  const it = { id, nome: '' };
  rondaExtraItens.push(it);
  const list = document.getElementById('ronda_extra_list');
  if(list) list.insertAdjacentHTML('beforeend', rondaExtraRowHTML(it, {}));
  salvarRascunhoRondaSilencioso();
}

function removerRondaExtraItem(id){
  rondaExtraItens = rondaExtraItens.filter(it=>it.id!==id);
  delete rondaAssinaturas[id];
  const row = document.getElementById('ronda_row_'+id);
  if(row) row.remove();
  salvarRascunhoRondaSilencioso();
}

function sigWrapperHTML(localId){
  const dataUrl = rondaAssinaturas[localId];
  if(dataUrl){
    return `
      <img class="sig-thumb" src="${dataUrl}" alt="Visto assinado" onclick="abrirModalAssinatura(${localId})">
      <button type="button" class="btn-text sig-remove" onclick="removerAssinatura(${localId})">remover</button>
    `;
  }
  return `<button type="button" class="mic-btn" onclick="abrirModalAssinatura(${localId})"><span class="mic-dot"></span>🖊️ Dar visto</button>`;
}

function abrirModalAssinatura(localId){
  sigModalLocalId = localId;
  const loc = LOCAIS_RONDA.find(l=>l.id===localId);
  let nome = loc ? loc.nome : '';
  if(!loc){
    const inp = document.getElementById('ronda_extra_nome_'+localId);
    nome = inp ? inp.value : '';
  }
  document.getElementById('sigModalTitle').textContent = 'Visto — ' + (nome||'');
  const overlay = document.getElementById('sigModalOverlay');
  overlay.style.display = 'flex';
  limparCanvasAssinatura();
}

function fecharModalAssinatura(){
  document.getElementById('sigModalOverlay').style.display = 'none';
  sigModalLocalId = null;
}

function setupSigCanvas(){
  const canvas = document.getElementById('sigCanvas');
  if(!canvas) return;
  const ctx = canvas.getContext('2d');
  ctx.lineWidth = 2.4;
  ctx.lineCap = 'round';
  ctx.strokeStyle = '#16283D';

  function getPos(evt){
    const rect = canvas.getBoundingClientRect();
    const scaleX = canvas.width / rect.width;
    const scaleY = canvas.height / rect.height;
    const point = evt.touches ? evt.touches[0] : evt;
    return { x: (point.clientX - rect.left) * scaleX, y: (point.clientY - rect.top) * scaleY };
  }
  function start(evt){
    evt.preventDefault();
    sigDrawing = true;
    const p = getPos(evt);
    ctx.beginPath();
    ctx.moveTo(p.x, p.y);
  }
  function move(evt){
    if(!sigDrawing) return;
    evt.preventDefault();
    const p = getPos(evt);
    ctx.lineTo(p.x, p.y);
    ctx.stroke();
  }
  function end(evt){
    if(evt) evt.preventDefault();
    sigDrawing = false;
  }
  canvas.onmousedown = start; canvas.onmousemove = move; canvas.onmouseup = end; canvas.onmouseleave = end;
  canvas.ontouchstart = start; canvas.ontouchmove = move; canvas.ontouchend = end;
}

function limparCanvasAssinatura(){
  const canvas = document.getElementById('sigCanvas');
  if(!canvas) return;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, canvas.width, canvas.height);
}

function salvarAssinatura(){
  const canvas = document.getElementById('sigCanvas');
  if(!canvas || sigModalLocalId===null) return;
  const ctx = canvas.getContext('2d');
  const blank = document.createElement('canvas');
  blank.width = canvas.width; blank.height = canvas.height;
  const isBlank = canvas.toDataURL() === blank.toDataURL();
  if(isBlank){
    showToast('Assine na tela antes de salvar o visto.');
    return;
  }
  const dataUrl = canvas.toDataURL('image/png');
  rondaAssinaturas[sigModalLocalId] = dataUrl;
  const wrap = document.getElementById('ronda_sigwrap_'+sigModalLocalId);
  if(wrap) wrap.innerHTML = sigWrapperHTML(sigModalLocalId);
  // Marca automaticamente o local como visitado ao dar o visto.
  const chk = document.getElementById('ronda_check_'+sigModalLocalId);
  if(chk) chk.checked = true;
  fecharModalAssinatura();
  showToast('Visto salvo.');
  salvarRascunhoRondaSilencioso();
}

function removerAssinatura(localId){
  delete rondaAssinaturas[localId];
  const wrap = document.getElementById('ronda_sigwrap_'+localId);
  if(wrap) wrap.innerHTML = sigWrapperHTML(localId);
  salvarRascunhoRondaSilencioso();
}

/* ================= Assinatura do envolvido/qualificado (B.O. e A.O.) =================
   Mesma técnica de assinatura por toque/mouse da Ronda e do Relatório, só que chaveada
   pelo id do envolvido dentro do formulário atual (vítima, autor, testemunha, comunicante). */
function envSigWrapperHTML(id){
  const dataUrl = envolvidoAssinaturas[id];
  if(dataUrl){
    return `
      <img class="sig-thumb" src="${dataUrl}" alt="Assinatura do envolvido" onclick="abrirModalAssinaturaEnvolvido(${id})">
      <button type="button" class="btn-text sig-remove" onclick="removerAssinaturaEnvolvido(${id})">remover</button>
    `;
  }
  return `<button type="button" class="mic-btn" onclick="abrirModalAssinaturaEnvolvido(${id})"><span class="mic-dot"></span>🖊️ Assinar</button>`;
}

function abrirModalAssinaturaEnvolvido(id){
  envSigModalId = id;
  const e = envolvidos.find(x=>x.id===id);
  document.getElementById('envSigModalTitle').textContent = 'Assinatura — ' + (e && e.nome ? e.nome : (e ? e.tipo : ''));
  const overlay = document.getElementById('envSigModalOverlay');
  overlay.style.display = 'flex';
  limparCanvasAssinaturaEnvolvido();
}

function fecharModalAssinaturaEnvolvido(){
  const overlay = document.getElementById('envSigModalOverlay');
  if(overlay) overlay.style.display = 'none';
  envSigModalId = null;
}

function setupEnvSigCanvas(){
  const canvas = document.getElementById('envSigCanvas');
  if(!canvas) return;
  const ctx = canvas.getContext('2d');
  ctx.lineWidth = 2.4;
  ctx.lineCap = 'round';
  ctx.strokeStyle = '#16283D';

  function getPos(evt){
    const rect = canvas.getBoundingClientRect();
    const scaleX = canvas.width / rect.width;
    const scaleY = canvas.height / rect.height;
    const point = evt.touches ? evt.touches[0] : evt;
    return { x: (point.clientX - rect.left) * scaleX, y: (point.clientY - rect.top) * scaleY };
  }
  function start(evt){
    evt.preventDefault();
    envSigDrawing = true;
    const p = getPos(evt);
    ctx.beginPath();
    ctx.moveTo(p.x, p.y);
  }
  function move(evt){
    if(!envSigDrawing) return;
    evt.preventDefault();
    const p = getPos(evt);
    ctx.lineTo(p.x, p.y);
    ctx.stroke();
  }
  function end(evt){
    if(evt) evt.preventDefault();
    envSigDrawing = false;
  }
  canvas.onmousedown = start; canvas.onmousemove = move; canvas.onmouseup = end; canvas.onmouseleave = end;
  canvas.ontouchstart = start; canvas.ontouchmove = move; canvas.ontouchend = end;
}

function limparCanvasAssinaturaEnvolvido(){
  const canvas = document.getElementById('envSigCanvas');
  if(!canvas) return;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, canvas.width, canvas.height);
}

function salvarAssinaturaEnvolvido(){
  const canvas = document.getElementById('envSigCanvas');
  if(!canvas || envSigModalId===null) return;
  const blank = document.createElement('canvas');
  blank.width = canvas.width; blank.height = canvas.height;
  const isBlank = canvas.toDataURL() === blank.toDataURL();
  if(isBlank){
    showToast('Assine na tela antes de salvar.');
    return;
  }
  const dataUrl = canvas.toDataURL('image/png');
  envolvidoAssinaturas[envSigModalId] = dataUrl;
  const e = envolvidos.find(x=>x.id===envSigModalId);
  if(e) e.assinatura = dataUrl;
  const wrap = document.getElementById('env_sigwrap_'+envSigModalId);
  if(wrap) wrap.innerHTML = envSigWrapperHTML(envSigModalId);
  fecharModalAssinaturaEnvolvido();
  showToast('Assinatura salva.');
}

function removerAssinaturaEnvolvido(id){
  delete envolvidoAssinaturas[id];
  const e = envolvidos.find(x=>x.id===id);
  if(e) e.assinatura = '';
  const wrap = document.getElementById('env_sigwrap_'+id);
  if(wrap) wrap.innerHTML = envSigWrapperHTML(id);
}

/* ================= Impressão digital do envolvido/qualificado (analfabetos) =================
   Usado quando a pessoa não sabe ou não pode escrever: registra a impressão digital
   (foto do polegar/carimbo com tinta) em vez da assinatura manuscrita. */
function toggleAnalfabeto(id, checked){
  const e = envolvidos.find(x=>x.id===id);
  if(!e) return;
  e.analfabeto = checked;
  if(!checked){ e.digital = ''; e.assinadoPor = ''; }
  const card = document.getElementById('envolvido_card_'+id);
  if(card) card.outerHTML = renderEnvolvidoCardHTML(e);
}

function envDigitalWrapperHTML(id){
  const e = envolvidos.find(x=>x.id===id);
  const dataUrl = e && e.digital;
  if(dataUrl){
    return `
      <img class="sig-thumb" src="${dataUrl}" alt="Impressão digital do envolvido">
      <button type="button" class="btn-text sig-remove" onclick="removerDigitalEnvolvido(${id})">remover</button>
    `;
  }
  return `
    <label class="mic-btn" style="cursor:pointer;display:inline-flex;">
      <span class="mic-dot"></span>👆 Coletar impressão digital
      <input type="file" accept="image/*" capture="environment" style="display:none;" onchange="handleDigitalFoto(${id}, this)">
    </label>
  `;
}

function handleDigitalFoto(id, input){
  const file = input.files && input.files[0];
  if(!file) return;
  const reader = new FileReader();
  reader.onload = function(ev){
    const e = envolvidos.find(x=>x.id===id);
    if(e) e.digital = ev.target.result;
    const wrap = document.getElementById('env_digitalwrap_'+id);
    if(wrap) wrap.innerHTML = envDigitalWrapperHTML(id);
    showToast('Impressão digital anexada.');
  };
  reader.readAsDataURL(file);
}

function removerDigitalEnvolvido(id){
  const e = envolvidos.find(x=>x.id===id);
  if(e) e.digital = '';
  const wrap = document.getElementById('env_digitalwrap_'+id);
  if(wrap) wrap.innerHTML = envDigitalWrapperHTML(id);
}

/* ================= Assinaturas do Relatório Diário (Encarregado / Motorista / Comando) =================
   Reaproveita a mesma técnica de assinatura por toque/mouse usada na Ronda Predeterminada,
   mas com um modal e canvas próprios, e chaveado por papel (encarregado/motorista/comando)
   em vez de por local. */
function renderRelAssinaturasSection(){
  return `
    <div class="section">
      <div class="section-head"><span class="section-num">ASS</span><h2>Assinaturas</h2></div>
      <div class="section-hint">Colete a assinatura de cada responsável antes de encerrar o relatório.</div>
      <div class="grid grid-3">
        ${REL_SIG_SLOTS.map(s=>`
          <div class="field">
            <label>${s.label}</label>
            <div id="rel_sigwrap_${s.key}">${relSigWrapperHTML(s.key, s.label)}</div>
          </div>
        `).join('')}
      </div>
    </div>
    <div class="sig-modal-overlay" id="relSigModalOverlay" style="display:none;">
      <div class="sig-modal">
        <div class="sig-modal-head">
          <strong id="relSigModalTitle">Assinatura</strong>
          <span style="font-size:12px;color:var(--text-soft);">Assine com o dedo ou o mouse</span>
        </div>
        <canvas id="relSigCanvas" width="520" height="220"></canvas>
        <div class="sig-modal-actions">
          <button type="button" class="btn-text" onclick="fecharModalAssinaturaRel()">Cancelar</button>
          <button type="button" class="btn-secondary" onclick="limparCanvasAssinaturaRel()">Limpar</button>
          <button type="button" class="btn-primary" onclick="salvarAssinaturaRel()">Salvar assinatura</button>
        </div>
      </div>
    </div>
  `;
}

function relSigWrapperHTML(key, label){
  const dataUrl = relAssinaturas[key];
  if(dataUrl){
    return `
      <img class="sig-thumb" src="${dataUrl}" alt="Assinatura ${esc(label)}" onclick="abrirModalAssinaturaRel('${key}','${esc(label)}')">
      <button type="button" class="btn-text sig-remove" onclick="removerAssinaturaRel('${key}')">remover</button>
    `;
  }
  return `<button type="button" class="mic-btn" onclick="abrirModalAssinaturaRel('${key}','${esc(label)}')"><span class="mic-dot"></span>🖊️ Assinar</button>`;
}

function abrirModalAssinaturaRel(key, label){
  relSigModalKey = key;
  document.getElementById('relSigModalTitle').textContent = 'Assinatura — ' + label;
  const overlay = document.getElementById('relSigModalOverlay');
  overlay.style.display = 'flex';
  limparCanvasAssinaturaRel();
}

function fecharModalAssinaturaRel(){
  const overlay = document.getElementById('relSigModalOverlay');
  if(overlay) overlay.style.display = 'none';
  relSigModalKey = null;
}

function setupRelSigCanvas(){
  const canvas = document.getElementById('relSigCanvas');
  if(!canvas) return;
  const ctx = canvas.getContext('2d');
  ctx.lineWidth = 2.4;
  ctx.lineCap = 'round';
  ctx.strokeStyle = '#16283D';

  function getPos(evt){
    const rect = canvas.getBoundingClientRect();
    const scaleX = canvas.width / rect.width;
    const scaleY = canvas.height / rect.height;
    const point = evt.touches ? evt.touches[0] : evt;
    return { x: (point.clientX - rect.left) * scaleX, y: (point.clientY - rect.top) * scaleY };
  }
  function start(evt){
    evt.preventDefault();
    relSigDrawing = true;
    const p = getPos(evt);
    ctx.beginPath();
    ctx.moveTo(p.x, p.y);
  }
  function move(evt){
    if(!relSigDrawing) return;
    evt.preventDefault();
    const p = getPos(evt);
    ctx.lineTo(p.x, p.y);
    ctx.stroke();
  }
  function end(evt){
    if(evt) evt.preventDefault();
    relSigDrawing = false;
  }
  canvas.onmousedown = start; canvas.onmousemove = move; canvas.onmouseup = end; canvas.onmouseleave = end;
  canvas.ontouchstart = start; canvas.ontouchmove = move; canvas.ontouchend = end;
}

function limparCanvasAssinaturaRel(){
  const canvas = document.getElementById('relSigCanvas');
  if(!canvas) return;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, canvas.width, canvas.height);
}

function salvarAssinaturaRel(){
  const canvas = document.getElementById('relSigCanvas');
  if(!canvas || !relSigModalKey) return;
  const blank = document.createElement('canvas');
  blank.width = canvas.width; blank.height = canvas.height;
  const isBlank = canvas.toDataURL() === blank.toDataURL();
  if(isBlank){
    showToast('Assine na tela antes de salvar.');
    return;
  }
  const dataUrl = canvas.toDataURL('image/png');
  relAssinaturas[relSigModalKey] = dataUrl;
  const label = (REL_SIG_SLOTS.find(s=>s.key===relSigModalKey)||{}).label || '';
  const wrap = document.getElementById('rel_sigwrap_'+relSigModalKey);
  if(wrap) wrap.innerHTML = relSigWrapperHTML(relSigModalKey, label);
  fecharModalAssinaturaRel();
  showToast('Assinatura salva.');
}

function removerAssinaturaRel(key){
  delete relAssinaturas[key];
  const label = (REL_SIG_SLOTS.find(s=>s.key===key)||{}).label || '';
  const wrap = document.getElementById('rel_sigwrap_'+key);
  if(wrap) wrap.innerHTML = relSigWrapperHTML(key, label);
}

async function submitRonda(encerrar){
  const data = fieldVal2('ronda_data');
  if(!data){
    showToast('Preencha ao menos a data da ronda.');
    return;
  }
  // Junta os locais de TODAS as regiões marcadas (e da Ronda Extra, se marcada) num único
  // registro — assim, marcar mais de uma região na mesma ronda não perde nenhuma delas.
  // Importante: também inclui qualquer região que já tenha dado preenchido mesmo que, nesse
  // momento, ela esteja desmarcada no filtro — assim, trocar de região no filtro (ex.: sair
  // da Região Sul e ir para a Ronda Extra) nunca apaga o que já foi marcado na região anterior.
  const categoriasParaSalvar = new Set([...rondaRegioesAtivas, ...categoriasRondaComDados()]);
  if(!categoriasParaSalvar.size){
    showToast('Escolha ao menos uma região da ronda antes de registrar.');
    return;
  }
  if(categoriasParaSalvar.size===1 && categoriasParaSalvar.has('Ronda Extra') && !rondaExtraItens.length){
    showToast('Adicione ao menos um local na Ronda Extra antes de registrar.');
    return;
  }
  const itens = [];
  categoriasParaSalvar.forEach(cat => {
    if(cat === 'Ronda Extra'){
      rondaExtraItens.forEach(it => {
        itens.push({
          id: it.id,
          categoria: 'Ronda Extra',
          nome: (document.getElementById('ronda_extra_nome_'+it.id)?.value || '').trim() || '(local sem nome)',
          endereco: '',
          checked: !!(document.getElementById('ronda_check_'+it.id)?.checked),
          horario: fieldVal2('ronda_hora_'+it.id),
          nota: fieldVal2('ronda_nota_'+it.id),
          assinatura: rondaAssinaturas[it.id] || ''
        });
      });
    } else {
      LOCAIS_RONDA.filter(loc => loc.categoria === cat).forEach(loc => {
        itens.push({
          id: loc.id,
          categoria: loc.categoria,
          nome: loc.nome,
          endereco: loc.endereco,
          checked: !!(document.getElementById('ronda_check_'+loc.id)?.checked),
          horario: fieldVal2('ronda_hora_'+loc.id),
          nota: fieldVal2('ronda_nota_'+loc.id),
          assinatura: rondaAssinaturas[loc.id] || ''
        });
      });
    }
  });
  const totalLocais = itens.length;
  const totalMarcados = itens.filter(i=>i.checked).length;
  const fp = (editingType==='ronda' && formPrefill) || {};
  const numeroFechamento = fp.numeroFechamento || '';
  // Uma ronda já encerrada continua encerrada mesmo que seja reaberta só para corrigir algum
  // dado (ex.: via Registro > Editar) — o botão de "Encerrar" só reabre o status se ela ainda
  // estiver em andamento.
  const statusFinal = (editingType==='ronda' && editingId && fp.status==='Encerrada') ? 'Encerrada' : (encerrar ? 'Encerrada' : 'Aberta');
  const fields = {
    data, equipe: fieldVal2('ronda_equipe'), viatura: fieldVal2('ronda_viatura'), turno: fieldVal2('ronda_turno'),
    talao: fieldVal2('ronda_talao'),
    motorista: fieldVal2('ronda_motorista'), encarregado: fieldVal2('ronda_encarregado'), auxiliar: fieldVal2('ronda_auxiliar'),
    regiao: [...categoriasParaSalvar].join(', '),
    descricao: fieldVal2('ronda_descricao'),
    respNome: fieldVal2('ronda_respNome'), respMat: fieldVal2('ronda_respMat'), respGrad: fieldVal2('ronda_respGrad'),
    itens, totalLocais, totalMarcados,
    assinaturas: { ...relAssinaturas },
    numeroFechamento,
    status: statusFinal
  };
  rondaSubmetendo = true;
  await saveGeneric('ronda', fields);
  rondaSubmetendo = false;
  relAssinaturas = {};
  rondaRegioesAtivas = new Set();
  rondaExtraItens = [];
  rondaExtraSeq = 0;
  rondaContinuandoDeRascunho = false;
  descartarRascunhoRondaSilencioso(currentUnit); // já foi registrado de verdade — o rascunho automático não é mais necessário
  if(statusFinal !== 'Encerrada' && detailType==='ronda' && detailId){
    // Ainda não encerrou: em vez de ficar na tela de detalhe, volta direto para o formulário
    // desta mesma ronda, já pronta para continuar marcando os próximos locais.
    openEditGeneric(detailId, 'ronda');
    showToast('Progresso salvo — a ronda continua em andamento. Continue marcando os locais.');
  }
}

/* ================= Detalhe genérico (A.O., Relatório, Vistoria) ================= */
const GENERIC_DETAIL_FIELDS = {
  ao: (o) => {
    const atendimentos = (o.atendimentos && o.atendimentos.length) ? o.atendimentos : [{
      numero: 1, hora: esc(o.horaInicio), endereco: esc(o.endereco), bairro: esc(o.bairro), natureza: esc(o.natureza),
      codigo: esc(o.codigo), codigoGeral: o.codigoGeral, historico: esc(o.historico),
      envolvidos: o.envolvidos, croqui: o.croqui, anexos: o.anexos
    }];
    const temArrayReal = !!(o.atendimentos && o.atendimentos.length);
    const envolvidoHTML = (e) => `
      <div class="doc-envolvido">
        <strong>${e.tipo}:</strong> ${e.nome||'(nome não informado)'}${e.nomeSocial? ' (nome social: '+e.nomeSocial+')':''} ${e.nascimento? '· Nasc. '+formatDateBR(e.nascimento):''} ${e.sexo? '· '+e.sexo:''}<br>
        <span style="color:var(--text-soft);">RG: ${e.rg||'—'} · CPF: ${e.cpf||'—'} · Tel: ${e.telefone||'—'} · Lesão: ${e.lesao==='sim'?'Sim':'Não'}</span>
        ${e.endereco? `<br><span style="color:var(--text-soft);">Endereço: ${e.endereco}${e.bairro? ' — '+e.bairro:''}${e.cidade? ' — '+e.cidade:''}</span>`:''}
        ${e.filiacao? `<br><span style="color:var(--text-soft);">Filiação: ${e.filiacao}</span>`:''}
        ${e.cutis? `<br><span style="color:var(--text-soft);">Cútis: ${e.cutis}</span>`:''}
        ${(e.nacionalidade||e.naturalidade)? `<br><span style="color:var(--text-soft);">${e.nacionalidade?'Nacionalidade: '+e.nacionalidade:''}${e.nacionalidade&&e.naturalidade?' · ':''}${e.naturalidade?'Naturalidade: '+e.naturalidade:''}</span>`:''}
        ${e.profissao? `<br><span style="color:var(--text-soft);">Profissão: ${e.profissao}</span>`:''}
        ${e.estadoCivil? `<br><span style="color:var(--text-soft);">Estado civil: ${e.estadoCivil}</span>`:''}
        ${e.obs? `<br><span style="color:var(--text-soft);">Obs.: ${e.obs}</span>`:''}
        ${e.tipo==='Testemunha' && e.relacao? `<br><span style="color:var(--text-soft);">Relação: ${e.relacao}</span>`:''}
        ${e.tipo==='Testemunha' && e.relato? `<br><span style="color:var(--text-soft);">Relato: ${e.relato}</span>`:''}
        ${e.assinatura? `<br><img class="sig-thumb" src="${e.assinatura}" alt="Assinatura de ${esc(e.nome||e.tipo)}">` : ''}
      </div>`;
    return `
    <div class="doc-block"><h3>Dados da guarnição ${o.status==='Aberta'?'<span style=\"color:var(--crimson);font-size:11px;text-transform:uppercase;font-weight:700;\">· Plantão em aberto</span>':''}</h3><div class="doc-grid">
      <div><span>Data</span>${formatDateBR(o.data)}</div>
      <div><span>Equipe</span>${esc(o.equipe)||'—'}</div>
      <div><span>Viatura</span>${esc(o.viatura)||'—'}</div>
      <div><span>Talão da viatura</span>${esc(o.talao)||'—'}</div>
      <div><span>Motorista</span>${esc(o.motorista)||'—'}</div>
      <div><span>Encarregado</span>${esc(o.encarregado)||'—'}</div>
      <div><span>Auxiliar</span>${esc(o.auxiliar)||'—'}</div>
    </div></div>
    ${atendimentos.map((a,i)=>`
      <div class="doc-block" style="border:1px solid var(--line);border-radius:8px;padding:16px;">
        <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:10px;">
          <h3 style="margin-top:0;">Atendimento nº ${String(a.numero||i+1).padStart(2,'0')}</h3>
          ${temArrayReal ? `<button type="button" class="btn-secondary no-print" style="flex:none;" onclick="abrirEditarAtendimento(${o.id},${i})">✏️ Editar este atendimento</button>` : ''}
        </div>
        <div class="doc-grid">
          <div><span>Número do A.O. (CECOM)</span>${a.numeroCecom||'—'}</div>
          <div><span>Hora inicial</span>${a.horaInicio||a.hora||'—'}</div>
          <div><span>Hora final</span>${a.horaFim||'—'}</div>
          <div><span>Km inicial</span>${a.kmInicial||'—'}</div>
          <div><span>Km final</span>${a.kmFinal||'—'}</div>
        </div>
        <div class="doc-grid" style="margin-top:10px;">
          <div style="grid-column:span 2;"><span>Endereço</span>${a.endereco||'—'}</div>
          <div><span>Bairro</span>${a.bairro||'—'}</div>
          <div style="grid-column:span 2;"><span>Natureza</span>${a.natureza||'—'}</div>
          <div><span>Código</span>${a.codigo||'—'}</div>
          <div style="grid-column:span 3;"><span>Código do catálogo geral</span>${a.codigoGeral||'—'}</div>
        </div>
        <p class="doc-narrative" style="margin-top:10px;">${a.historico||''}</p>
        ${(a.envolvidos||[]).length ? `
          <div style="margin-top:10px;">
            <strong style="font-size:11px;color:var(--gold);text-transform:uppercase;letter-spacing:.3px;">Qualificação do indivíduo (${a.envolvidos.length})</strong>
            ${a.envolvidos.map(envolvidoHTML).join('')}
          </div>` : ''}
        ${(a.croqui && (Array.isArray(a.croqui)?a.croqui.length:true)) ? `
          <div style="margin-top:10px;">
            <strong style="font-size:11px;color:var(--gold);text-transform:uppercase;letter-spacing:.3px;">Croqui do veículo</strong>
            <div class="anexos-list">${(Array.isArray(a.croqui)?a.croqui:[a.croqui]).map(img=>`<img src="${img}" style="width:140px;height:100px;object-fit:cover;border-radius:8px;border:1px solid var(--line);">`).join('')}</div>
          </div>` : ''}
        ${(a.anexos||[]).length ? `
          <div style="margin-top:10px;">
            <strong style="font-size:11px;color:var(--gold);text-transform:uppercase;letter-spacing:.3px;">Anexos</strong>
            <div class="anexos-list">${a.anexos.map(x=>`<div class="anexo-thumb">${x.dataUrl && x.dataUrl.startsWith('data:image')?`<img src="${x.dataUrl}">`:`<div class="anexo-file-icon">📄</div>`}<div class="anexo-name">${esc(x.name)}</div></div>`).join('')}</div>
          </div>` : ''}
      </div>
    `).join('')}
    <div class="doc-block"><h3>Responsável pelo registro</h3><div class="doc-grid">
      <div><span>Nome</span>${esc(o.respNome)||'—'}</div><div><span>Matrícula</span>${esc(o.respMat)||'—'}</div><div><span>Graduação</span>${esc(o.respGrad)||'—'}</div>
    </div></div>
    <div class="doc-block" style="margin-bottom:0;"><h3>Assinaturas</h3><div class="doc-grid">
      ${REL_SIG_SLOTS.map(s=>`<div><span>${s.label}</span>${(o.assinaturas && o.assinaturas[s.key]) ? `<br><img class="sig-thumb" src="${o.assinaturas[s.key]}" alt="Assinatura ${s.label}">` : '—'}</div>`).join('')}
    </div></div>
  `;
  },
  rel: (o) => `
    <div class="doc-block"><h3>Dados do turno ${o.status==='Aberto'?'<span style="color:var(--crimson);font-size:11px;text-transform:uppercase;font-weight:700;">· Relatório em aberto</span>':''}</h3><div class="doc-grid">
      <div><span>Data</span>${formatDateBR(o.data)}</div>
      <div><span>Equipe</span>${esc(o.equipe)||'—'}</div>
      <div><span>Viatura</span>${esc(o.viatura)||'—'}</div>
      <div><span>Talão da viatura</span>${esc(o.talao)||'—'}</div>
      <div><span>Turno</span>${esc(o.turno)||'—'}</div>
      <div><span>Motorista</span>${esc(o.motorista)||'—'}</div>
      <div><span>Encarregado</span>${esc(o.encarregado)||'—'}</div>
      <div><span>Auxiliar</span>${esc(o.auxiliar)||'—'}</div>
      <div><span>Km inicial do plantão</span>${esc(o.kmInicial)||'—'}</div>
      <div><span>Km final do plantão</span>${esc(o.kmFinal)||'—'}</div>
    </div></div>
    <div class="doc-block"><h3>Resumo das atividades</h3><p class="doc-narrative">${o.resumo||''}</p></div>
    <div class="doc-block"><h3>Ocorrências atendidas</h3><p class="doc-narrative">${o.ocorrencias||'—'}</p></div>
    <div class="doc-block"><h3>Observações gerais</h3><p class="doc-narrative">${esc(o.observacoes)||'—'}</p></div>
    <div class="doc-block"><h3>Responsável pelo registro</h3><div class="doc-grid">
      <div><span>Nome</span>${esc(o.respNome)||'—'}</div><div><span>Matrícula</span>${esc(o.respMat)||'—'}</div><div><span>Graduação</span>${esc(o.respGrad)||'—'}</div>
    </div></div>
    <div class="doc-block" style="margin-bottom:0;"><h3>Assinaturas</h3><div class="doc-grid">
      ${REL_SIG_SLOTS.map(s=>`<div><span>${s.label}</span>${(o.assinaturas && o.assinaturas[s.key]) ? `<br><img class="sig-thumb" src="${o.assinaturas[s.key]}" alt="Assinatura ${s.label}">` : '—'}</div>`).join('')}
    </div></div>
  `,
  vist: (o) => `
    <div class="doc-block"><h3>Dados da vistoria</h3><div class="doc-grid">
      <div><span>Data</span>${formatDateBR(o.data)}</div>
      <div><span>Hora</span>${esc(o.hora)||'—'}</div>
      <div><span>Viatura</span>${esc(o.vtr)||'—'}</div>
      <div><span>Equipe</span>${esc(o.equipe)||'—'}</div>
      <div><span>Motorista</span>${esc(o.motorista)||'—'}</div>
      <div><span>Encarregado</span>${esc(o.encarregado)||'—'}</div>
      <div><span>Auxiliar</span>${esc(o.auxiliar)||'—'}</div>
      <div><span>Km de abastecimento</span>${esc(o.km)||'—'}</div>
      <div><span>Tipo de combustível</span>${esc(o.tipoCombustivel)||'—'}</div>
      <div><span>Nível de combustível</span>${esc(o.combustivel)||'—'}</div>
    </div></div>
    <div class="doc-block"><h3>Checklist</h3><div class="doc-grid">
      ${CHECK_ITENS.map(it=>`<div><span>${it.label}</span>${(o.checklist && o.checklist[it.id]) || '—'}</div>`).join('')}
    </div></div>
    <div class="doc-block"><h3>Avarias / danos encontrados</h3><p class="doc-narrative">${esc(o.avarias)||'—'}</p></div>
    <div class="doc-block"><h3>Responsável pela vistoria</h3><div class="doc-grid">
      <div><span>Nome</span>${esc(o.respNome)||'—'}</div><div><span>Matrícula</span>${esc(o.respMat)||'—'}</div><div><span>Graduação</span>${esc(o.respGrad)||'—'}</div>
    </div></div>
    <div class="doc-block" style="margin-bottom:0;"><h3>Assinaturas</h3><div class="doc-grid">
      ${REL_SIG_SLOTS.map(s=>`<div><span>${s.label}</span>${(o.assinaturas && o.assinaturas[s.key]) ? `<br><img class="sig-thumb" src="${o.assinaturas[s.key]}" alt="Assinatura ${s.label}">` : '—'}</div>`).join('')}
    </div></div>
  `,
  ronda: (o) => {
    const itens = o.itens || [];
    const categorias = [...new Set(itens.map(i=>i.categoria))];
    return `
    <div class="doc-block"><h3>Dados da guarnição</h3><div class="doc-grid">
      <div><span>Data</span>${formatDateBR(o.data)}</div>
      <div><span>Equipe</span>${esc(o.equipe)||'—'}</div>
      <div><span>Viatura</span>${esc(o.viatura)||'—'}</div>
      <div><span>Talão da viatura</span>${esc(o.talao)||'—'}</div>
      <div><span>Turno</span>${esc(o.turno)||'—'}</div>
      <div><span>Motorista</span>${esc(o.motorista)||'—'}</div>
      <div><span>Encarregado</span>${esc(o.encarregado)||'—'}</div>
      <div><span>Auxiliar</span>${esc(o.auxiliar)||'—'}</div>
      <div><span>Região da ronda</span>${esc(o.regiao)||(itens[0] && itens[0].categoria)||'—'}</div>
      <div><span>Locais visitados</span>${o.totalMarcados||0} de ${o.totalLocais||itens.length}</div>
    </div></div>
    <div class="doc-block"><h3>Descrição da ronda</h3><p class="doc-narrative">${esc(o.descricao)||'—'}</p></div>
    ${categorias.map(cat => `
      <div class="doc-block"><h3>${cat}</h3>
        ${itens.filter(i=>i.categoria===cat).map(i => `
          <div class="ronda-doc-row">
            <div class="ronda-doc-status">${i.checked ? '✅' : '⬜'}</div>
            <div class="ronda-doc-info">
              <strong>${esc(i.nome)}</strong>
              ${i.endereco? `<div style="color:var(--text-soft);font-size:12.5px;">${esc(i.endereco)}</div>`:''}
              <div style="color:var(--text-soft);font-size:12.5px;">${i.checked? 'Visitado às '+(i.horario||'—') : 'Não visitado neste turno'}</div>
              ${i.nota? `<div style="color:var(--ink);font-size:12.5px;margin-top:3px;"><em>Anotação:</em> ${esc(i.nota)}</div>`:''}
            </div>
            ${i.assinatura ? `<img class="sig-thumb" src="${i.assinatura}" alt="Visto">` : ''}
          </div>
        `).join('')}
      </div>
    `).join('')}
    <div class="doc-block"><h3>Responsável pelo registro</h3><div class="doc-grid">
      <div><span>Nome</span>${esc(o.respNome)||'—'}</div><div><span>Matrícula</span>${esc(o.respMat)||'—'}</div><div><span>Graduação</span>${esc(o.respGrad)||'—'}</div>
    </div></div>
    <div class="doc-block" style="margin-bottom:0;"><h3>Assinaturas</h3><div class="doc-grid">
      ${REL_SIG_SLOTS.map(s=>`<div><span>${s.label}</span>${(o.assinaturas && o.assinaturas[s.key]) ? `<br><img class="sig-thumb" src="${o.assinaturas[s.key]}" alt="Assinatura ${s.label}">` : '—'}</div>`).join('')}
    </div></div>
    `;
  }
};

function renderGenericDetail(o, type){
  const app = document.getElementById('app');
  const cfg = TYPES[type];
  const rows = GENERIC_DETAIL_FIELDS[type](o);
  app.innerHTML = `
    <div class="card">
      <div class="doc">
        <img class="doc-watermark" src="brasao.png" alt="">
        <div class="doc-head">
          <div style="display:flex;align-items:flex-start;gap:14px;">
            <img src="brasao.png" alt="Brasão GCM Matão" style="width:44px;height:44px;border-radius:50%;flex:none;margin-top:2px;">
            <div>
              <p class="doc-title">${cfg.label} — Guarda Civil Municipal de Matão/SP</p>
              <p class="doc-sub">Secretaria Municipal de Segurança Pública · Lei Federal nº 13.022/2014</p>
            </div>
          </div>
          <div class="doc-proto">
            <div class="lbl">Protocolo</div>
            <div class="num">${o.protocolo}</div>
            <div style="margin-top:6px;display:flex;gap:6px;flex-wrap:wrap;justify-content:flex-end;">
              <span class="status-pill status-${o.status}">${o.status}</span>
              ${type==='ao' ? `<span class="status-pill status-${o.statusOcorrencia||'Registrada'}">${o.statusOcorrencia||'Registrada'}</span>` : ''}
            </div>
          </div>
        </div>
        ${bloqueioMsg(o,'editar/excluir') ? `
          <div class="edit-note" style="margin-bottom:20px;color:var(--crimson);">
            🔒 ${passouPrazoEdicao(o) ? 'Este registro passou do prazo de 48 horas e não pode mais ser alterado por ninguém, nem mesmo por quem o criou.' : 'Este registro é da equipe <strong>'+esc(o.equipe)+'</strong>. Você está vendo apenas para consulta — como sua equipe é <strong>'+(equipeAtual||'não configurada')+'</strong>, não é possível editar, alterar status ou excluir.'}
          </div>` : ''}
        ${o.editado && (o.historicoEdicoes||[]).length ? `
          <div class="edit-note" style="margin-bottom:20px;">
            ✏️ Este registro foi corrigido/atualizado ${o.historicoEdicoes.length}x após o registro original.
            Última edição: ${formatDateTimeBR(o.historicoEdicoes[o.historicoEdicoes.length-1].em)}
            por ${esc(o.historicoEdicoes[o.historicoEdicoes.length-1].por)}.
          </div>` : ''}
        ${o.numeroFechamento ? `<div class="edit-note" style="margin-bottom:20px;">🔗 Vinculado ao fechamento do plantão <strong>${esc(o.numeroFechamento)}</strong> — use esse número na aba "Fechamento" para gerar o PDF consolidado.</div>` : ''}
        ${rows}
        ${(o.croqui && (Array.isArray(o.croqui) ? o.croqui.length : true)) ? `<div class="doc-block"><h3>Croqui do veículo</h3><div class="anexos-list">${(Array.isArray(o.croqui)?o.croqui:[o.croqui]).map(img=>`<img src="${img}" style="width:160px;height:120px;object-fit:cover;border-radius:8px;border:1px solid var(--line);">`).join('')}</div></div>` : ''}
        ${(o.anexos||[]).length ? `<div class="doc-block" style="margin-bottom:0;"><h3>Anexos</h3><div class="anexos-list">${o.anexos.map(a=>`<div class="anexo-thumb">${a.dataUrl && a.dataUrl.startsWith('data:image')?`<img src="${a.dataUrl}">`:`<div class="anexo-file-icon">📄</div>`}<div class="anexo-name">${esc(a.name)}</div></div>`).join('')}</div></div>` : ''}
      </div>
      <div class="doc-actions">
        <button class="btn-secondary" onclick="setView('list')">← Voltar à lista</button>
        <button class="btn-secondary" onclick="tentarEditarGeneric(${o.id},'${type}')">✏️ Editar / corrigir dados</button>
        <button class="btn-secondary" onclick="window.print()">🖨 ${type==='ao' ? 'Gerar arquivo único do plantão (imprimir / salvar PDF)' : 'Imprimir / salvar PDF'}</button>
        ${type!=='rel' ? `<button class="btn-secondary" onclick="tentarAlterarStatus(${o.id},'${type}')">Alterar status</button>` : ''}
        <button class="btn-danger" onclick="tentarExcluir(${o.id},'${type}')">Excluir registro</button>
      </div>
    </div>
  `;
}

/* ================= DETAIL ================= */
function renderDetail(){
  const type = detailType || 'bo';
  const o = TYPES[type].arr().find(x=>x.id===detailId);
  const app = document.getElementById('app');
  if(!o){ app.innerHTML = `<div class="card"><div class="empty-state">Registro não encontrado.</div></div>`; return; }
  if(type !== 'bo'){ renderGenericDetail(o, type); return; }
  renderBODetail(o);
}

/* ================= Fechamento (documento consolidado por número(s) de encerramento) ================= */
function renderFechamentoTab(){
  const app = document.getElementById('app');
  const sugestao = numeroFechamentoSugerido();
  const total = fechamentoResultados.length;
  const qtdNumeros = fechamentoNumeros.length;

  app.innerHTML = `
    <div class="card no-print">
      <div class="section">
        <div class="section-head"><span class="section-num">FECH</span><h2>Fechamento do plantão — documento consolidado</h2></div>
        <div class="section-hint">Ao encerrar o Relatório Diário, o código de fechamento é gerado automaticamente e esta aba já aparece preenchida com todos os documentos daquele plantão (mesma equipe e data). Se precisar reabrir um fechamento antigo, digite o código abaixo e toque em "Adicionar" — ou consulte a aba "📁 Arquivos", onde todo plantão encerrado fica salvo automaticamente.</div>
        <div class="grid grid-2">
          <div class="field"><label>Número de encerramento</label><input type="text" id="fech_busca" placeholder="Ex: FECH-ALPHA-20260708-0001" value="${esc(sugestao)}" onkeydown="if(event.key==='Enter'){event.preventDefault();adicionarFechamento();}"></div>
          <div class="field" style="display:flex;align-items:flex-end;"><button type="button" class="btn-primary" onclick="adicionarFechamento()">➕ Adicionar</button></div>
        </div>
        ${qtdNumeros ? `
          <div class="section-hint" style="margin:14px 0 6px;">Números já adicionados (${qtdNumeros}):</div>
          <div style="display:flex;gap:8px;flex-wrap:wrap;">
            ${fechamentoNumeros.map(n=>`
              <span class="mic-btn" style="cursor:default;">${esc(n)}
                <button type="button" class="btn-text" style="padding:0;margin-left:4px;color:var(--crimson);" onclick="removerNumeroFechamento('${esc(n).replace(/'/g,"\\'")}')" title="Remover">✕</button>
              </span>
            `).join('')}
          </div>
        ` : ''}
        <div class="section-hint" style="margin-top:14px;">${total ? total+' documento(s) reunido(s) até agora, de '+qtdNumeros+' número(s) de encerramento.' : (qtdNumeros? 'Nenhum documento foi encontrado com o(s) número(s) adicionado(s) — confira se foi digitado igual em todas as abas.' : '')}</div>
        ${total ? `<div class="grid grid-1" style="margin-top:6px;">
          ${fechamentoResultados.map(r=>`
            <div class="occ-row" onclick="openDetail(${r.record.id},'${r.type}')">
              <div><span class="type-badge type-${r.type}">${TYPE_LABELS[r.type]||r.type}</span></div>
              <div><div class="occ-nat">${r.record.protocolo}</div><div class="occ-sub">${formatDateBR(r.record.data)} · Equipe ${r.record.equipe||'—'} · Fech. ${esc(r.record.numeroFechamento||'—')}</div></div>
              <div style="text-align:center;font-size:16px;">👁</div>
            </div>
          `).join('')}
        </div>` : ''}
        <div style="display:flex;gap:10px;flex-wrap:wrap;margin-top:16px;">
          ${qtdNumeros ? `<button class="btn-text" onclick="limparFechamento()">🗑 Limpar tudo</button>` : ''}
          ${total ? `<button class="btn-primary" onclick="window.print()">🖨 Gerar PDF único (imprimir / salvar)</button>` : ''}
        </div>
      </div>
    </div>
    ${total ? `<div class="card" style="margin-top:16px;">
      <div class="doc">
        <img class="doc-watermark" src="brasao.png" alt="">
        <div class="doc-head">
          <div style="display:flex;align-items:flex-start;gap:14px;">
            <img src="brasao.png" alt="Brasão GCM Matão" style="width:44px;height:44px;border-radius:50%;flex:none;margin-top:2px;">
            <div>
              <p class="doc-title">Fechamento consolidado do plantão — Guarda Civil Municipal de Matão/SP</p>
              <p class="doc-sub">Secretaria Municipal de Segurança Pública · Lei Federal nº 13.022/2014</p>
            </div>
          </div>
          <div class="doc-proto">
            <div class="lbl">Nº(s) de encerramento</div>
            <div class="num" style="font-size:14px;">${fechamentoNumeros.map(esc).join(' · ')}</div>
            <div style="margin-top:6px;font-size:11.5px;color:var(--text-soft);">${total} documento(s)</div>
          </div>
        </div>
        ${fechamentoResultados.map((r,i)=>`
          <div class="fechamento-doc-item${i===0?' fechamento-doc-item--first':''}">
            <span class="fechamento-doc-badge">${TYPE_LABELS[r.type]||r.type} · ${r.record.protocolo}</span>
            ${r.type==='bo' ? boBodyRows(r.record) : GENERIC_DETAIL_FIELDS[r.type](r.record)}
          </div>
        `).join('')}
      </div>
    </div>` : ''}
  `;
}

// Ordem fixa de exibição no PDF de fechamento, independente da ordem em que
// cada documento foi registrado: Relatório Diário, Vistoria, Ronda, A.O., B.O.
const FECHAMENTO_TYPE_ORDER = ['rel','vist','ronda','ao','bo'];

/* ================= Arquivos — histórico automático de plantões fechados ================= */
/* Toda vez que um Relatório Diário é encerrado, um número de fechamento é gerado e gravado em
   todos os documentos daquele plantão (ver confirmarEncerrarRel / vincularDocumentosDoPlantao).
   Esta aba não guarda nada por conta própria: ela varre os documentos já salvos e agrupa
   automaticamente por número de fechamento, então qualquer plantão encerrado aparece aqui sem
   nenhuma ação extra do usuário — é o "arquivo morto" permanente de todos os fechamentos. */
let arquivoSelecionado = null; // numeroFechamento aberto na tela de detalhe
let arquivosEquipeFiltro = null; // equipe selecionada nas sub-abas da tela Arquivos ('todas' ou nome da equipe)
let arquivosBusca = ''; // texto digitado na busca por data / nº de A.O. / B.O. / fechamento

function listarArquivosFechados(){
  const grupos = {};
  Object.keys(TYPES).forEach(type=>{
    TYPES[type].arr().forEach(rec=>{
      const num = (rec.numeroFechamento||'').trim();
      if(!num) return;
      if(!grupos[num]){
        grupos[num] = { numeroFechamento: num, equipe: rec.equipe||'—', data: rec.data||'', docs: [], maxTs: 0 };
      }
      grupos[num].docs.push({ type, record: rec });
      const ts = rec.criadoTs || 0;
      if(ts > grupos[num].maxTs) grupos[num].maxTs = ts;
      if(rec.data && (!grupos[num].data || rec.data > grupos[num].data)) grupos[num].data = rec.data;
      if(rec.equipe) grupos[num].equipe = rec.equipe;
    });
  });
  return Object.values(grupos).sort((a,b)=> b.maxTs - a.maxTs);
}

function selecionarArquivosEquipe(eq){
  arquivosEquipeFiltro = eq;
  render();
}

function onArquivosBuscaInput(v){
  arquivosBusca = v;
  renderArquivosTab();
}

// Filtra os fechamentos pelo texto digitado: aceita nº de fechamento, data
// (digitada como DD/MM/AAAA, DD/MM ou só o dia/mês/ano) e nº de protocolo de
// qualquer documento do plantão (A.O., B.O., Ronda, Vistoria, Relatório).
function filtrarArquivosPorBusca(lista, termo){
  const q = (termo||'').trim().toLowerCase();
  if(!q) return lista;
  return lista.filter(g=>{
    const dataBR = formatDateBR(g.data).toLowerCase();
    const campos = [
      g.numeroFechamento,
      g.data,
      dataBR,
      g.equipe,
      ...g.docs.map(d=>d.record.protocolo||''),
      ...g.docs.map(d=>d.record.numeroAO||''),
      ...g.docs.map(d=>d.record.numeroCecom||''),
      ...g.docs.map(d=>d.record.numeroAOCecom||''),
      ...g.docs.map(d=>d.record.numeroBOCecom||'')
    ].filter(Boolean).join(' ').toLowerCase();
    return campos.includes(q);
  });
}

function renderArquivosTab(){
  const app = document.getElementById('app');
  const todos = listarArquivosFechados();

  // Na primeira vez que a aba é aberta nesta sessão, já cai direto na sub-aba
  // da equipe do login (puxada automaticamente) — evita ter que procurar.
  if(arquivosEquipeFiltro === null){
    arquivosEquipeFiltro = equipeAtual || 'todas';
  }

  const contagemPorEquipe = {};
  todos.forEach(g=>{ contagemPorEquipe[g.equipe] = (contagemPorEquipe[g.equipe]||0) + 1; });

  const porEquipe = arquivosEquipeFiltro==='todas' ? todos : todos.filter(g=>(g.equipe||'').trim()===arquivosEquipeFiltro);
  const arquivos = filtrarArquivosPorBusca(porEquipe, arquivosBusca);

  app.innerHTML = `
    <div class="card">
      <div class="section">
        <div class="section-head"><span class="section-num">📁</span><h2>Arquivos — plantões encerrados</h2></div>
        <div class="section-hint">Toda vez que o Relatório Diário de um plantão é encerrado, o fechamento gerado é salvo automaticamente aqui, já na aba da equipe puxada do login, reunindo A.O., B.O., Rondas e Vistorias daquele turno. Toque em um item para reabrir, conferir ou imprimir/salvar o PDF único do plantão.</div>
        <div class="field" style="margin-top:14px;">
          <label>🔎 Buscar por data, nº de fechamento, A.O. ou B.O.</label>
          <input type="text" id="arquivosBuscaInput" placeholder="Ex: 10/07/2026, AO-2026-014, BO-2026-003..." value="${esc(arquivosBusca)}" oninput="onArquivosBuscaInput(this.value)">
        </div>
        <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:10px;">
          <button type="button" class="mic-btn ${arquivosEquipeFiltro==='todas'?'chip-active':''}" onclick="selecionarArquivosEquipe('todas')">Todas (${todos.length})</button>
          ${EQUIPES.map(eq=>`
            <button type="button" class="mic-btn ${arquivosEquipeFiltro===eq?'chip-active':''}" onclick="selecionarArquivosEquipe('${eq}')">${eq}${equipeAtual===eq?' 👤':''} (${contagemPorEquipe[eq]||0})</button>
          `).join('')}
        </div>
        ${arquivos.length ? `<div class="grid grid-1" style="margin-top:16px;">
          ${arquivos.map(g=>`
            <div class="occ-row" onclick="abrirArquivo('${esc(g.numeroFechamento).replace(/'/g,"\\'")}')">
              <div><span class="type-badge" style="background:#F3EEE1;color:var(--gold);">📁</span></div>
              <div><div class="occ-nat">${esc(g.numeroFechamento)}</div><div class="occ-sub">${formatDateBR(g.data)} · Equipe ${esc(g.equipe)} · ${g.docs.length} documento(s)${arquivosBusca.trim() ? ' · '+g.docs.map(d=>esc(d.record.protocolo||'')).filter(Boolean).join(', ') : ''}</div></div>
              <div style="text-align:center;font-size:16px;">👁</div>
            </div>
          `).join('')}
        </div>` : `<div class="empty-state" style="margin-top:16px;">${arquivosBusca.trim() ? 'Nenhum fechamento encontrado para "'+esc(arquivosBusca)+'".' : (arquivosEquipeFiltro==='todas' ? 'Nenhum plantão encerrado ainda. Assim que um Relatório Diário for encerrado, o fechamento do plantão aparecerá aqui automaticamente.' : 'Nenhum plantão encerrado ainda para a equipe '+esc(arquivosEquipeFiltro)+'.')}</div>`}
      </div>
    </div>
  `;
  // Restaura foco e posição do cursor no campo de busca após o re-render
  // (o innerHTML recria o elemento, então sem isso o campo perde o foco a cada tecla).
  const buscaInp = document.getElementById('arquivosBuscaInput');
  if(buscaInp){
    buscaInp.focus();
    const pos = buscaInp.value.length;
    buscaInp.setSelectionRange(pos, pos);
  }
}

function abrirArquivo(numero){
  arquivoSelecionado = numero;
  setView('arquivo_detail');
}

function renderArquivoDetail(){
  const app = document.getElementById('app');
  const grupos = listarArquivosFechados();
  const grupo = grupos.find(g=>g.numeroFechamento===arquivoSelecionado);
  if(!grupo){
    app.innerHTML = `<div class="card"><div class="empty-state">Arquivo não encontrado.<br><br><button class="btn-secondary" onclick="setView('arquivos')">← Voltar aos arquivos</button></div></div>`;
    return;
  }
  const docs = [...grupo.docs].sort((a,b)=>{
    const oa = FECHAMENTO_TYPE_ORDER.indexOf(a.type);
    const ob = FECHAMENTO_TYPE_ORDER.indexOf(b.type);
    if(oa !== ob) return oa - ob;
    return (a.record.criadoTs||0) - (b.record.criadoTs||0);
  });
  app.innerHTML = `
    <div class="card no-print">
      <div class="section">
        <div class="section-head"><span class="section-num">📁</span><h2>Arquivo — ${esc(grupo.numeroFechamento)}</h2></div>
        <div class="section-hint">${formatDateBR(grupo.data)} · Equipe ${esc(grupo.equipe)} · ${docs.length} documento(s)</div>
        <div style="display:flex;gap:10px;flex-wrap:wrap;margin-top:16px;">
          <button class="btn-text" onclick="setView('arquivos')">← Voltar aos arquivos</button>
          <button class="btn-primary" onclick="window.print()">🖨 Imprimir / salvar PDF</button>
        </div>
      </div>
    </div>
    <div class="card" style="margin-top:16px;">
      <div class="doc">
        <img class="doc-watermark" src="brasao.png" alt="">
        <div class="doc-head">
          <div style="display:flex;align-items:flex-start;gap:14px;">
            <img src="brasao.png" alt="Brasão GCM Matão" style="width:44px;height:44px;border-radius:50%;flex:none;margin-top:2px;">
            <div>
              <p class="doc-title">Fechamento consolidado do plantão — Guarda Civil Municipal de Matão/SP</p>
              <p class="doc-sub">Secretaria Municipal de Segurança Pública · Lei Federal nº 13.022/2014</p>
            </div>
          </div>
          <div class="doc-proto">
            <div class="lbl">Nº de encerramento</div>
            <div class="num" style="font-size:14px;">${esc(grupo.numeroFechamento)}</div>
            <div style="margin-top:6px;font-size:11.5px;color:var(--text-soft);">${docs.length} documento(s)</div>
          </div>
        </div>
        ${docs.map((r,i)=>`
          <div class="fechamento-doc-item${i===0?' fechamento-doc-item--first':''}">
            <span class="fechamento-doc-badge">${TYPE_LABELS[r.type]||r.type} · ${r.record.protocolo}</span>
            ${r.type==='bo' ? boBodyRows(r.record) : GENERIC_DETAIL_FIELDS[r.type](r.record)}
          </div>
        `).join('')}
      </div>
    </div>
  `;
}

function recalcularFechamentoResultados(){
  const numsLower = fechamentoNumeros.map(n=>n.toLowerCase());
  const resultados = [];
  Object.keys(TYPES).forEach(type=>{
    TYPES[type].arr().forEach(rec=>{
      const num = (rec.numeroFechamento||'').trim().toLowerCase();
      if(num && numsLower.includes(num)){
        resultados.push({ type, record: rec });
      }
    });
  });
  resultados.sort((a,b)=>{
    const oa = FECHAMENTO_TYPE_ORDER.indexOf(a.type);
    const ob = FECHAMENTO_TYPE_ORDER.indexOf(b.type);
    if(oa !== ob) return oa - ob;
    return (a.record.criadoTs||0) - (b.record.criadoTs||0);
  });
  fechamentoResultados = resultados;
}

function adicionarFechamento(){
  const num = fieldVal2('fech_busca').trim();
  if(!num){
    showToast('Digite um número de encerramento para adicionar.');
    return;
  }
  salvarNumeroFechamentoAtual(num);
  const jaTem = fechamentoNumeros.some(n=>n.toLowerCase()===num.toLowerCase());
  if(!jaTem) fechamentoNumeros.push(num);
  recalcularFechamentoResultados();
  const encontrados = fechamentoResultados.filter(r=>(r.record.numeroFechamento||'').trim().toLowerCase()===num.toLowerCase()).length;
  showToast(jaTem ? 'Esse número já estava na lista.' : (encontrados ? encontrados+' documento(s) adicionado(s).' : 'Número adicionado, mas nenhum documento foi encontrado com ele ainda.'));
  const input = document.getElementById('fech_busca');
  if(input) input.value = '';
  render();
}

function removerNumeroFechamento(num){
  fechamentoNumeros = fechamentoNumeros.filter(n=>n!==num);
  recalcularFechamentoResultados();
  render();
}

function limparFechamento(){
  fechamentoNumeros = [];
  fechamentoResultados = [];
  render();
}

function boBodyRows(o){
  return `
        <div class="doc-block">
          <h3>Dados da guarnição</h3>
          <div class="doc-grid">
            <div><span>Número do B.O. (CECOM)</span>${esc(o.numeroBOCecom)||'—'}</div>
            <div><span>Data</span>${formatDateBR(o.data)}</div>
            <div><span>Horário</span>${esc(o.horaInicio)||'—'} ${esc(o.horaFim)? 'às '+esc(o.horaFim):''}</div>
            <div><span>Equipe</span>${esc(o.equipe)||'—'}</div>
            <div><span>Viatura</span>${esc(o.viatura)||'—'}</div>
            <div><span>Talão da viatura</span>${esc(o.talao)||'—'}</div>
            <div><span>Motorista</span>${esc(o.motorista)||'—'}</div>
            <div><span>Encarregado</span>${esc(o.encarregado)||'—'}</div>
            <div><span>Auxiliar</span>${esc(o.auxiliar)||'—'}</div>
            <div style="grid-column:span 2;"><span>GCMs de serviço</span>${o.gcms||'—'}</div>
            <div><span>Origem da comunicação</span>${esc(o.origem)||'—'}</div>
            <div><span>Solicitante</span>${esc(o.solicitante)||'—'}</div>
            <div><span>Telefone</span>${esc(o.solicitanteTel)||'—'}</div>
          </div>
        </div>

        <div class="doc-block">
          <h3>Local da ocorrência</h3>
          <div class="doc-grid">
            <div style="grid-column:span 2;"><span>Endereço</span>${esc(o.endereco)||'—'}</div>
            <div><span>Bairro</span>${esc(o.bairro)||'—'}</div>
            <div style="grid-column:span 2;"><span>Complemento / referência</span>${o.complemento||'—'}</div>
            <div><span>Ponto notável</span>${esc(o.ponto)||'—'}</div>
          </div>
        </div>

        <div class="doc-block">
          <h3>Natureza da ocorrência</h3>
          <div class="doc-grid">
            <div style="grid-column:span 2;"><span>Categoria</span>${esc(o.natureza)}</div>
            <div><span>Código</span>${esc(o.codigo)||'—'}</div>
            <div style="grid-column:span 3;"><span>Código do catálogo geral</span>${o.codigoGeral||'—'}</div>
          </div>
          ${esc(o.naturezaDesc)? `<p style="font-size:13.5px;margin-top:10px;">${esc(o.naturezaDesc)}</p>`:''}
        </div>

        <div class="doc-block">
          <h3>Qualificação dos envolvidos (${(o.envolvidos||[]).length})</h3>
          ${(o.envolvidos||[]).length===0? '<p style="font-size:13px;color:var(--text-soft);">Nenhum envolvido registrado.</p>' :
            o.envolvidos.map(e=>`
              <div class="doc-envolvido">
                <strong>${e.tipo}:</strong> ${e.nome||'(nome não informado)'}${e.nomeSocial? ' (nome social: '+e.nomeSocial+')':''} ${e.nascimento? '· Nasc. '+formatDateBR(e.nascimento):''} ${e.sexo? '· '+e.sexo:''}<br>
                <span style="color:var(--text-soft);">RG: ${e.rg||'—'} · CPF: ${e.cpf||'—'} · Tel: ${e.telefone||'—'} · Lesão: ${e.lesao==='sim'?'Sim':'Não'}</span>
                ${e.endereco? `<br><span style="color:var(--text-soft);">Endereço: ${e.endereco}${e.bairro? ' — '+e.bairro:''}${e.cidade? ' — '+e.cidade:''}</span>`:''}
                ${e.filiacao? `<br><span style="color:var(--text-soft);">Filiação: ${e.filiacao}</span>`:''}
                ${e.cutis? `<br><span style="color:var(--text-soft);">Cútis: ${e.cutis}</span>`:''}
                ${(e.nacionalidade||e.naturalidade)? `<br><span style="color:var(--text-soft);">${e.nacionalidade?'Nacionalidade: '+e.nacionalidade:''}${e.nacionalidade&&e.naturalidade?' · ':''}${e.naturalidade?'Naturalidade: '+e.naturalidade:''}</span>`:''}
                ${e.profissao? `<br><span style="color:var(--text-soft);">Profissão: ${e.profissao}</span>`:''}
                ${e.estadoCivil? `<br><span style="color:var(--text-soft);">Estado civil: ${e.estadoCivil}</span>`:''}
                ${e.obs? `<br><span style="color:var(--text-soft);">Obs.: ${e.obs}</span>`:''}
                ${e.tipo==='Testemunha' && e.relacao? `<br><span style="color:var(--text-soft);">Relação: ${e.relacao}</span>`:''}
                ${e.tipo==='Testemunha' && e.relato? `<br><span style="color:var(--text-soft);">Relato: ${e.relato}</span>`:''}
                ${e.assinatura? `<br><img class="sig-thumb" src="${e.assinatura}" alt="Assinatura de ${esc(e.nome||e.tipo)}">` : ''}
              </div>
            `).join('')
          }
        </div>

        <div class="doc-block">
          <h3>Histórico da ocorrência</h3>
          <p class="doc-narrative">${esc(o.historico)||''}</p>
        </div>

        <div class="doc-block">
          <h3>Providências e encaminhamentos</h3>
          ${(o.providencias||[]).length? `<ul style="margin:0;padding-left:18px;font-size:13.5px;">${o.providencias.map(p=>`<li>${p}</li>`).join('')}</ul>` : '<p style="font-size:13px;color:var(--text-soft);">Nenhuma providência marcada.</p>'}
          <div class="doc-grid" style="margin-top:12px;">
            <div style="grid-column:span 2;"><span>Material apreendido</span>${esc(o.material)||'—'}</div>
            <div><span>Entregue a</span>${esc(o.entregue)||'—'}</div>
          </div>
        </div>

        <div class="doc-block">
          <h3>Responsável pelo registro</h3>
          <div class="doc-grid">
            <div><span>Nome</span>${esc(o.respNome)||'—'}</div>
            <div><span>Matrícula</span>${esc(o.respMat)||'—'}</div>
            <div><span>Graduação</span>${esc(o.respGrad)||'—'}</div>
            <div><span>Login de registro</span>${esc(o.criadoPorLogin)||'—'}</div>
          </div>
        </div>
        <div class="doc-block"><h3>Assinaturas</h3><div class="doc-grid">
          ${REL_SIG_SLOTS.map(s=>`<div><span>${s.label}</span>${(o.assinaturas && o.assinaturas[s.key]) ? `<br><img class="sig-thumb" src="${o.assinaturas[s.key]}" alt="Assinatura ${s.label}">` : '—'}</div>`).join('')}
        </div></div>
        ${(o.croqui && (Array.isArray(o.croqui) ? o.croqui.length : true)) ? `<div class="doc-block"><h3>Croqui do veículo</h3><div class="anexos-list">${(Array.isArray(o.croqui)?o.croqui:[o.croqui]).map(img=>`<img src="${img}" style="width:160px;height:120px;object-fit:cover;border-radius:8px;border:1px solid var(--line);">`).join('')}</div></div>` : ''}
        ${(o.anexos||[]).length ? `<div class="doc-block" style="margin-bottom:0;"><h3>Anexos</h3><div class="anexos-list">${o.anexos.map(a=>`<div class="anexo-thumb">${a.dataUrl && a.dataUrl.startsWith('data:image')?`<img src="${a.dataUrl}">`:`<div class="anexo-file-icon">📄</div>`}<div class="anexo-name">${esc(a.name)}</div></div>`).join('')}</div></div>` : ''}
  `;
}

function renderBODetail(o){
  const app = document.getElementById('app');
  app.innerHTML = `
    <div class="card">
      <div class="doc">
        <img class="doc-watermark" src="brasao.png" alt="">
        <div class="doc-head">
          <div style="display:flex;align-items:flex-start;gap:14px;">
            <img src="brasao.png" alt="Brasão GCM Matão" style="width:44px;height:44px;border-radius:50%;flex:none;margin-top:2px;">
            <div>
              <p class="doc-title">Boletim de Ocorrência — Guarda Civil Municipal de Matão/SP</p>
              <p class="doc-sub">Secretaria Municipal de Segurança Pública · Lei Federal nº 13.022/2014</p>
            </div>
          </div>
          <div class="doc-proto">
            <div class="lbl">Protocolo</div>
            <div class="num">${o.protocolo}</div>
            <div style="margin-top:6px;display:flex;gap:6px;flex-wrap:wrap;justify-content:flex-end;">
              <span class="status-pill status-${o.status}">${o.status}</span>
              ${o.situacaoBO==='Aberta' ? `<span class="status-pill status-Aberta">🔄 Em andamento</span>` : ''}
            </div>
          </div>
        </div>

        ${o.editado && (o.historicoEdicoes||[]).length ? `
          <div class="edit-note" style="margin-bottom:20px;">
            ✏️ Este registro foi corrigido/atualizado ${o.historicoEdicoes.length}x após o registro original.
            Última edição: ${formatDateTimeBR(o.historicoEdicoes[o.historicoEdicoes.length-1].em)}
            por ${esc(o.historicoEdicoes[o.historicoEdicoes.length-1].por)}.
          </div>
        ` : ''}
        ${bloqueioMsg(o,'editar/excluir') ? `
          <div class="edit-note" style="margin-bottom:20px;color:var(--crimson);">
            🔒 ${passouPrazoEdicao(o) ? 'Este registro passou do prazo de 48 horas e não pode mais ser alterado por ninguém, nem mesmo por quem o criou.' : 'Este registro é da equipe <strong>'+esc(o.equipe)+'</strong>. Você está vendo apenas para consulta — como sua equipe é <strong>'+(equipeAtual||'não configurada')+'</strong>, não é possível editar, alterar status ou excluir.'}
          </div>` : ''}
        ${o.numeroAO ? `<div class="edit-note" style="margin-bottom:20px;">🔗 Vinculado ao Atendimento de Ocorrência <strong>${esc(o.numeroAO)}</strong>${o.numeroAtendimento? ' — atendimento nº <strong>'+esc(o.numeroAtendimento)+'</strong>':''}${o.numeroAOCecom? ' — Número do A.O. (CECOM) <strong>'+esc(o.numeroAOCecom)+'</strong>':''}.</div>` : ''}
        ${o.numeroFechamento ? `<div class="edit-note" style="margin-bottom:20px;">🔗 Vinculado ao fechamento do plantão <strong>${esc(o.numeroFechamento)}</strong> — use esse número na aba "Fechamento" para gerar o PDF consolidado.</div>` : ''}
        ${boBodyRows(o)}
      </div>

      <div class="doc-actions">
        <button class="btn-secondary" onclick="setView('list')">← Voltar à lista</button>
        <button class="btn-secondary" onclick="tentarEditarBO(${o.id})">✏️ Editar / corrigir dados</button>
        <button class="btn-secondary" onclick="window.print()">🖨 Imprimir / salvar PDF</button>
        <button class="btn-secondary" onclick="tentarAlterarStatus(${o.id},'bo')">Alterar status</button>
        <button class="btn-danger" onclick="tentarExcluir(${o.id},'bo')">Excluir registro</button>
      </div>
    </div>
  `;
}

async function cycleStatus(id){
  const o = occurrences.find(x=>x.id===id);
  const order = ['Registrada','Encaminhada','Resolvida'];
  const novoStatus = order[(order.indexOf(o.status)+1)%order.length];
  await saveOccurrence({ ...o, status: novoStatus });
  showToast('Status atualizado para: '+novoStatus);
}

async function deleteOccurrence(id){
  if(!confirm('Tem certeza que deseja excluir este registro? Esta ação não pode ser desfeita.')) return;
  await deleteOccurrenceRemote(id);
  showToast('Registro excluído.');
  setView('list');
}

/* ================= Máscara de horário (HH:MM) ================= */
// Substitui o seletor nativo de horário (type="time"), que em alguns
// aparelhos Android abre uma roleta difícil de ajustar, por um campo
// de texto simples com digitação direta no formato HH:MM.
document.addEventListener('input', function(e){
  const el = e.target;
  if(!el.classList || !el.classList.contains('time-input')) return;
  let digits = el.value.replace(/\D/g,'').slice(0,4);
  let out = digits;
  if(digits.length >= 3){
    out = digits.slice(0,2) + ':' + digits.slice(2);
  }
  el.value = out;
});
document.addEventListener('blur', function(e){
  const el = e.target;
  if(!el.classList || !el.classList.contains('time-input')) return;
  let v = el.value;
  if(!v) return;
  let digits = v.replace(/\D/g,'');
  if(digits.length === 0){ el.value=''; return; }
  if(digits.length <= 2){
    // só a hora foi digitada; assume minuto 00
    digits = digits.padStart(2,'0') + '00';
  } else {
    digits = digits.padEnd(4,'0').slice(0,4);
  }
  let h = Math.min(parseInt(digits.slice(0,2),10) || 0, 23);
  let m = Math.min(parseInt(digits.slice(2,4),10) || 0, 59);
  el.value = String(h).padStart(2,'0') + ':' + String(m).padStart(2,'0');
}, true);

/* ================= Máscara de data (DD/MM/AAAA) ================= */
// Mesma ideia da máscara de horário acima: em vez do seletor nativo de
// calendário (type="date"), a Data de nascimento (A.O. e B.O.) usa digitação
// direta, igual ao campo de hora.
document.addEventListener('input', function(e){
  const el = e.target;
  if(!el.classList || !el.classList.contains('date-input')) return;
  let digits = el.value.replace(/\D/g,'').slice(0,8);
  let out = digits;
  if(digits.length >= 5){
    out = digits.slice(0,2) + '/' + digits.slice(2,4) + '/' + digits.slice(4);
  } else if(digits.length >= 3){
    out = digits.slice(0,2) + '/' + digits.slice(2);
  }
  el.value = out;
});
document.addEventListener('blur', function(e){
  const el = e.target;
  if(!el.classList || !el.classList.contains('date-input')) return;
  let v = el.value;
  if(!v) return;
  let digits = v.replace(/\D/g,'');
  if(digits.length === 0){ el.value=''; return; }
  digits = digits.padEnd(8,'0').slice(0,8);
  let d = Math.min(Math.max(parseInt(digits.slice(0,2),10) || 1, 1), 31);
  let m = Math.min(Math.max(parseInt(digits.slice(2,4),10) || 1, 1), 12);
  let y = parseInt(digits.slice(4,8),10) || new Date().getFullYear();
  el.value = String(d).padStart(2,'0') + '/' + String(m).padStart(2,'0') + '/' + String(y).padStart(4,'0');
}, true);

/* ================= Init ================= */
(function init(){
  tickClock();
  iniciarAutoSaveRascunho();
  iniciarAutoSaveRonda();
  if(firebaseUnavailable){
    const tabsBar = document.getElementById('tabsBar');
    if(tabsBar) tabsBar.style.display = 'none';
    const unitSwitchEl = document.getElementById('unitSwitch');
    if(unitSwitchEl) unitSwitchEl.style.display = 'none';
    const cs = document.getElementById('connStatus');
    if(cs) cs.innerHTML = '🔴 Sem conexão com o Firebase';
    document.getElementById('app').innerHTML = `
      <div class="card"><div class="empty-state">
        ⚠️ Não foi possível carregar os serviços da nuvem agora.<br>
        Isso costuma acontecer quando a internet está fraca ou instável no momento em que o app abre.<br><br>
        <button class="btn-secondary" onclick="location.reload()">🔄 Tentar novamente</button>
      </div></div>
    `;
    return;
  }
  document.getElementById('app').innerHTML = `<div class="card"><div class="empty-state">Verificando login…</div></div>`;
})();

if('serviceWorker' in navigator){
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('sw.js').catch(err => console.log('SW falhou:', err));
  });
}
