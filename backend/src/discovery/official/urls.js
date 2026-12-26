'use strict';
const { ufcResource } = require('./ufc-urls');
const { ufsmResource } = require('./ufsm-urls');
const jaguariaiva = require('./jaguariaiva-urls');

const FEDERAL_INDEX = 'https://www.gov.br/receitafederal/pt-br/acesso-a-informacao/concursos-publicos/concurso-publico-2026';
const UFOPA_INDEX = 'https://concursos.ufopa.edu.br/concursos/';
const UFOPA_DOWNLOAD = /^https:\/\/concursos\.ufopa\.edu\.br\/concursos\/publicacoes\/[1-9]\d{0,8}\/download\/$/;
const ANNOUNCEMENT = /^https:\/\/www\.gov\.br\/receitafederal\/pt-br\/assuntos\/noticias\/2026\/[a-z]{3,12}\/comunicado-receita-federal-publica-edital-de-concurso-para-a-carreira-tributaria-e-aduaneira$/;
const DOWNLOAD = '/edital.pdf/@@download/file';
const VIEW = '/edital.pdf/view';

function attachment(url, suffix) {
  return url.endsWith(suffix) && ANNOUNCEMENT.test(url.slice(0, -suffix.length));
}

// Check the literal href. Do not normalize credentials, encoded separators or traversal into allowed URLs.
function allowedResource(url, kind) {
  if (typeof url !== 'string' || url.length > 512 || /[\s\\?#%]/.test(url)) return false;
  if (ufcResource(url, kind) || ufsmResource(url, kind) || jaguariaiva.allowed(url, kind)) return true;
  if (kind === 'robots') return url === 'https://www.gov.br/robots.txt' ||
    url === 'https://concursos.ufopa.edu.br/robots.txt';
  if (kind === 'html') return url === FEDERAL_INDEX || url === UFOPA_INDEX ||
    ANNOUNCEMENT.test(url) || attachment(url, VIEW);
  if (kind === 'pdf') return UFOPA_DOWNLOAD.test(url) || attachment(url, DOWNLOAD);
  return false;
}

module.exports = { FEDERAL_INDEX, UFOPA_INDEX, ANNOUNCEMENT, VIEW, DOWNLOAD, allowedResource };
