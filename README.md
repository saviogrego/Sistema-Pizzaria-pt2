Feito por:
- Sávio Gabriel Grego Pereira - RA: 2510472
- Gabriel de Oliveira - RA: 2507887

  
## Sistema de Gestão para Pizzaria (Typescript + Node.js + Painel Web Admin)

Este projeto implementa um sistema completo de gestão para uma pizzaria, focado em otimizar o fluxo de pedidos e o controle administrativo. Consiste em uma **API RESTful** robusta em **TypeScript** e um **Painel Administrativo Web** simples e funcional em HTML/CSS/JavaScript.

Os dados são persistidos em um banco de dados relacional, garantindo a integridade e o rastreamento dos pedidos, clientes e produtos.

## Recursos

  * **Tecnologia Backend:** **TypeScript** com **Node.js** para tipagem forte e segurança no servidor.
  * **Interface Admin:** Painel web (`admin.html`) para controle total, acessível via navegador.
  * **Fluxo de Pedidos:** Gerenciamento do ciclo de vida do pedido através dos status:
      * **aberto** -> **preparando** -> **finalizado**.
  * **Ações Administrativas:**
      * Aceitar pedidos (`aberto` para `preparando`).
      * Finalizar pedidos (`preparando` para `finalizado`).
  * **Gestão de Entidades:** Cadastro de produtos (`/admin/produtos`) e consulta de clientes (`/admin/clientes`).
  * **Relatórios Financeiros:** Geração de relatórios de vendas diários e mensais para acompanhamento de faturamento.
  * **Persistência de Dados:** Utilização de Banco de Dados Relacional para garantir a integridade dos dados, como o campo `nome` na tabela `clientes` sendo `NOT NULL`.

## Estrutura de Pastas

A arquitetura do projeto separa claramente o código do servidor (`src`) dos arquivos estáticos do cliente (`public`).

```
SISTEMA-PIZZARIA-TYPESCRIPT/
├─ dist/          
│  └─ index.js    
├─ node_modules/  
├─ public/        
│  ├─ css/        
│  ├─ js/         
│  ├─ admin.html  
│  ├─ clientes.html
│  └─ ...
├─ src/          
│  ├─ database.ts 
│  ├─ index.ts    
│  └─ server.ts   
├─ .env           
├─ package.json
├─ package-lock.json
├─ README.md     
└─ tsconfig.json  

```

## Pré-requisitos

  * **Node.js 16+** (recomendado 18 ou 20)
  * **npm** (gerenciador de pacotes)
  * **Servidor de Banco de Dados** (necessário para persistência)

## Instalação

Na **raiz** do projeto (onde está o `package.json`), execute:

```bash
# 1. Instala as dependências do projeto
npm install
# ou
npm i

# 2. Instala dependências de desenvolvimento do TypeScript
npm i -D typescript ts-node @types/node
```

#### Scripts no `package.json` 

```json
{
  "scripts": {
    "dev": "ts-node-dev --respawn src/index.ts",
    "dev:web": "ts-node-dev --respawn src/server.ts",
    "build": "tsc",
    "start": "node dist/index.js"
  }
}
```

##  Como executar

Executa o servidor diretamente a partir dos arquivos TypeScript, ideal para testes:

## No terminal:

npm run dev:web


Após iniciar o servidor, a API e o painel administrativo estarão acessíveis via navegador, em **`http://localhost:3000`**.

## Uso do Painel Administrativo

O Painel Admin (`admin.html`) permite o controle completo do sistema:

1.  **Login:** Acesso restrito via senha administrativa.
2.  **Pedidos em Preparação:**
      * Pedidos com status **`aberto`** exibem o botão **Aceitar**.
      * Pedidos com status **`preparando`** exibem o botão **Finalizar**.
      * *Regra de Negócio:* Somente pedidos em status `preparando` podem ser finalizados. Se tentar finalizar um pedido `aberto`, um erro será retornado.
3.  **Pedidos Finalizados:** Exibe o histórico de vendas concluídas.
4.  **Relatórios:** Permite selecionar uma data (`r_data`) ou mês (`r_mes`) para gerar relatórios de faturamento, exibindo os dados dos pedidos finalizados (`id`, `metodo`, `valor`, `criado_em`, `cliente`).

## Estrutura de Dados (Exemplo)

O banco de dados armazena as entidades de forma relacional. A tabela `clientes` (exemplo), possui a seguinte estrutura:

| table\_name | column\_name | data\_type | is\_nullable |
| :---: | :---: | :---: | :---: |
| clientes | id | integer | NO |
| clientes | nome | text | NO |
| clientes | telefone | text | YES |
| clientes | email | text | YES |
| clientes | endereco | text | YES |

**Observação:** O campo `nome` é **obrigatório** (`NO`) para garantir a identificação correta do cliente no sistema.


