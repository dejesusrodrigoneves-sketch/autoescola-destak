// Removido: o Asaas nao oferece tokenizacao no navegador com chave publica.
// O endpoint /v3/creditCard/tokenizeCreditCard exige a chave SECRETA (access_token),
// ou seja, so pode ser chamado do servidor — e mesmo assim faria o cartao passar
// por nos. O fluxo correto e PCI-safe e a fatura hospedada (invoiceUrl), que e
// o que o checkout usa agora. Este arquivo pode ser apagado.
