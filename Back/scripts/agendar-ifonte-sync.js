const cron = require('node-cron');
const { main } = require('./sincronizar-ifonte');

function agendarSincronizacao() {
  const cronPattern = '0 11 * * 1-6';
  const timezone = 'America/Sao_Paulo';

  cron.schedule(cronPattern, async () => {
    console.log(`[${new Date().toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' })}] Iniciando sincronização iFonte automatizada...`);
    try {
      await main();
      console.log('Sincronização concluída.');
    } catch (erro) {
      console.error('Erro na sincronização:', erro.message);
    }
  }, { timezone });

  console.log(`Agendamento configurado: todos os dias úteis (Seg-Sáb) às 11:00 da manhã (Horário de SP)`);
}

agendarSincronizacao();