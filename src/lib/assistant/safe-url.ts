// Links nas respostas do assistente: só caminhos do próprio app. Qualquer endereço externo
// poderia levar dados do usuário na URL (o texto das transações pode conter instruções plantadas)

/** Devolve a URL se for um caminho interno ("/dashboard/..."); senão, string vazia */
export function safeAssistantUrl(url: string) {
	return url.startsWith('/') && !url.startsWith('//') ? url : ''
}
