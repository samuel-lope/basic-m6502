# Referência Completa — OSI 6502 BASIC Version 1.0 Rev 3.2

Esta documentação detalha **todos os comandos, operadores, funções e códigos de erro** presentes exatamente na ROM compilada deste projeto (`vendor/msbasic` com perfil `-D osi`, flags `CONFIG_10A` e `CONFIG_SMALL`).

---

## 1. Características desta Versão

- **Banner de boot:** `31999 BYTES FREE` (padrão 32 KB) ou até `54527 BYTES FREE` (expansão 54 KB) — `OSI 6502 BASIC VERSION 1.0 REV 3.2 / COPYRIGHT 1977 BY MICROSOFT CO.`
- **Caixa alta obrigatória:** palavras-chave e variáveis devem ser digitadas em **MAIÚSCULAS** (`PRINT`, não `print`). O terminal web possui o toggle `UPPERCASE` ativado por padrão.
- **Precisão numérica:** ponto flutuante Microsoft de 4 bytes (`BYTES_FP = 4`, ~6 dígitos significativos).
- **Variáveis:** nomes de 1 ou 2 caracteres alfanuméricos significativos (ex.: `A`, `A1`, `SUM`). Sufixo `$` indica string (`A$`); sem sufixo indica número real (`A`).
- **Múltiplas instruções na mesma linha:** separadas por `:` (ex.: `10 A=5 : PRINT A`).
- **Quebra de linha:** `CR` (`\r`, ASCII `0x0D`).
- **Edição e controle no terminal:**
  - `Backspace` / `_` (`0x5F`): apaga o último caractere da linha atual.
  - `@`: cancela a linha atual e inicia uma nova linha.
  - `Ctrl+C` (`0x03`): interrompe a execução de programa ou `LIST` (`BREAK IN ...`).
  - `Ctrl+O` (`0x0F`): alterna supressão de saída de caracteres até o próximo `Ctrl+O`.

---

## 2. Comandos (Statements)

### Controle de Programa e Ambiente

| Comando | Sintaxe | Descrição | Exemplo |
| --- | --- | --- | --- |
| `NEW` | `NEW` | Apaga o programa atual e limpa todas as variáveis da memória | `NEW` |
| `LIST` | `LIST [inicio][-fim]` | Lista o programa na memória (todo, uma linha ou intervalo) | `LIST`, `LIST 10-50`, `LIST 20-` |
| `RUN` | `RUN [linha]` | Limpa variáveis e executa o programa do início (ou da linha informada) | `RUN`, `RUN 100` |
| `CONT` | `CONT` | Retoma execução após `STOP`, `END` ou `Ctrl+C` | `CONT` |
| `CLEAR` | `CLEAR` | Zera todas as variáveis e arrays (sem apagar o programa) | `CLEAR` |
| `END` | `END` | Encerra a execução do programa e retorna ao prompt `OK` | `90 END` |
| `STOP` | `STOP` | Interrompe a execução exibindo `BREAK IN <linha>` (permite `CONT`) | `50 STOP` |
| `REM` | `REM <texto>` | Comentário; o restante da linha é ignorado na execução | `10 REM CALCULA MEDIA` |

---

### Fluxo de Controle e Laços

| Comando | Sintaxe | Descrição | Exemplo |
| --- | --- | --- | --- |
| `GOTO` | `GOTO <linha>` | Desvia incondicionalmente para a linha especificada | `40 GOTO 10` |
| `GOSUB` | `GOSUB <linha>` | Chama sub-rotina na linha especificada (empilha retorno) | `20 GOSUB 500` |
| `RETURN` | `RETURN` | Retorna da sub-rotina para a instrução seguinte ao último `GOSUB` | `590 RETURN` |
| `IF ... THEN` | `IF <cond> THEN <linha \| instr>` | Executa instrução ou salta para linha se `<cond>` for diferente de `0` | `30 IF A>10 THEN 100` |
| `ON ... GOTO` | `ON <expr> GOTO l1,l2,...` | Salta para a *n*-ésima linha conforme `INT(expr)` (`1, 2, ...`) | `20 ON X GOTO 100,200,300` |
| `ON ... GOSUB` | `ON <expr> GOSUB l1,l2,...` | Chama a *n*-ésima sub-rotina conforme `INT(expr)` | `20 ON X GOSUB 500,600` |
| `FOR ... TO ... STEP` | `FOR <var>=<ini> TO <fim> [STEP <inc>]` | Inicia laço contado (padrão `STEP 1`) | `10 FOR I=10 TO 0 STEP -2` |
| `NEXT` | `NEXT [var[,var2...]]` | Incrementa variável do `FOR` e repete enquanto dentro do limite | `30 NEXT I` |

---

### Variáveis, Arrays e Funções do Usuário

| Comando | Sintaxe | Descrição | Exemplo |
| --- | --- | --- | --- |
| `LET` | `[LET] <var> = <expr>` | Atribui valor numérico ou string a uma variável (`LET` é opcional) | `10 LET X=42` ou `10 X=42` |
| `DIM` | `DIM <var>(d1[,d2...])` | Aloca array (índices iniciam em `0`; sem `DIM`, limite implícito é `10`) | `10 DIM A(20),B$(5,5)` |
| `DEF FN` | `DEF FN<letra>(<arg>) = <expr>` | Define função matemática de 1 argumento invocável com `FN<letra>(x)` | `10 DEF FNS(X)=X*X` |

---

### Dados Inline

| Comando | Sintaxe | Descrição | Exemplo |
| --- | --- | --- | --- |
| `DATA` | `DATA <val1>[,val2...]` | Declara constantes numéricas ou strings para leitura sequencial | `100 DATA 10,20,"OI"` |
| `READ` | `READ <var1>[,var2...]` | Lê os próximos valores da lista `DATA` para as variáveis | `10 READ A,B,C$` |
| `RESTORE` | `RESTORE` | Reposiciona o ponteiro de leitura `READ` para o primeiro `DATA` | `50 RESTORE` |

---

### Entrada e Saída Serial

| Comando | Sintaxe | Descrição | Exemplo |
| --- | --- | --- | --- |
| `PRINT` (ou `?`) | `PRINT [expr][; \| , ...]` | Imprime expressões. `;` concatena sem espaço; `,` avança para próxima zona de tabulação; `;` no final suprime quebra de linha | `PRINT "OLA";2+2` |
| `INPUT` | `INPUT ["prompt";] <var1>[,var2...]` | Exibe prompt opcional (seguido de `? `) e aguarda entrada do usuário | `10 INPUT "NOME";N$` |
| `NULL` | `NULL <n>` | Define quantos bytes `NUL` (`0x00`) são emitidos após `CR/LF` (legado de teletipo; o emulador já filtra `0x00`) | `NULL 0` |

---

### Acesso Direto a Memória e Hardware

| Comando | Sintaxe | Descrição | Exemplo |
| --- | --- | --- | --- |
| `POKE` | `POKE <end>, <byte>` | Escreve um byte (`0`–`255`) no endereço decimal especificado (`0`–`65535`) | `POKE 65280,65` (imprime `A`) |
| `WAIT` | `WAIT <end>, <mask> [, <xor>]` | Faz polling em `<end>` até `((PEEK(end) XOR xor) AND mask) <> 0` | `WAIT 65282,1` (aguarda byte em `INCH`) |

> **Endereços MMIO úteis com `PEEK`/`POKE`/`WAIT`:**
> - `65280` (`$FF00`): `IO_OUTCH` (escrita envia caractere ao terminal)
> - `65281` (`$FF01`): `IO_INCH` (leitura consome caractere da fila de entrada)
> - `65282` (`$FF02`): `IO_STATUS` (bit `1` = entrada disponível, bit `2` = Ctrl+C)

---

### Armazenamento e Flash Memory (`.BAS` no Cloudflare D1 — `256 KB`)

| Comando | Sintaxe | Descrição | Exemplo |
| --- | --- | --- | --- |
| `FILES` | `FILES` | Lista todos os arquivos `.BAS` gravados na Flash da sessão e o espaço usado/livre | `FILES` |
| `SAVE` | `SAVE "<nome.bas>"` | Detokeniza o programa atual na RAM e salva como `.BAS` na Flash (`256 KB`) | `SAVE "DEMO.BAS"` |
| `LOAD` | `LOAD "<nome.bas>"` | Carrega e tokeniza um `.BAS` da Flash para a RAM (executa `NEW` antes) | `LOAD "DEMO.BAS"` |
| `KILL` | `KILL "<nome.bas>"` | Remove um arquivo `.BAS` da Flash da sessão | `KILL "DEMO.BAS"` |

---

## 3. Palavras-chave Auxiliares e Modificadores

| Palavra-chave | Uso | Descrição |
| --- | --- | --- |
| `TAB(n)` | Dentro de `PRINT` | Avança o cursor até a coluna `n` (`0`–`255`) |
| `SPC(n)` | Dentro de `PRINT` | Imprime `n` espaços em branco |
| `TO` | Em `FOR ... TO` | Define o limite final do laço |
| `STEP` | Em `FOR ... STEP` | Define o incremento do laço (pode ser negativo ou decimal) |
| `THEN` | Em `IF ... THEN` | Separa a condição da ação |
| `FN` | Em `FN<letra>(x)` | Invoca função definida por `DEF FN` |
| `NOT` | Expressões | Negação lógica bitwise de inteiro 16-bit com sinal (`NOT 0 = -1`) |

---

## 4. Operadores (Ordem de Precedência)

1. `(...)` — Parênteses
2. `^` — Exponenciação (`2^3` = `8`)
3. `-` (unário) — Negação aritmética
4. `*`, `/` — Multiplicação e divisão
5. `+`, `-` — Adição, subtração e concatenação de strings (`"A"+"B"`)
6. `=`, `<>`, `<`, `>`, `<=`, `>=` — Relacionais (retornam `-1` para verdadeiro, `0` para falso)
7. `NOT` — Negação bitwise 16-bit
8. `AND` — Conjunção bitwise 16-bit
9. `OR` — Disjunção bitwise 16-bit

---

## 5. Funções Intrínsecas

### Matemáticas

| Função | Descrição | Exemplo |
| --- | --- | --- |
| `SGN(x)` | Sinal de `x`: `-1` (`x<0`), `0` (`x=0`), `1` (`x>0`) | `PRINT SGN(-42)` → `-1` |
| `INT(x)` | Maior inteiro menor ou igual a `x` (floor) | `PRINT INT(-2.3)` → `-3` |
| `ABS(x)` | Valor absoluto de `x` | `PRINT ABS(-9)` → `9` |
| `SQR(x)` | Raiz quadrada de `x` (`x >= 0`) | `PRINT SQR(81)` → `9` |
| `RND(x)` | Número pseudoaleatório entre `0` e `1` (`x>0` próximo; `x=0` repete; `x<0` nova semente) | `PRINT INT(RND(1)*10)+1` |
| `LOG(x)` | Logaritmo natural $\ln(x)$ (`x > 0`) | `PRINT LOG(2.71828)` |
| `EXP(x)` | Exponencial $e^x$ | `PRINT EXP(1)` |
| `SIN(x)` | Seno de `x` (radianos) | `PRINT SIN(1.5708)` |
| `COS(x)` | Cosseno de `x` (radianos) | `PRINT COS(0)` → `1` |
| `TAN(x)` | Tangente de `x` (radianos) | `PRINT TAN(0.7854)` |
| `ATN(x)` | Arco-tangente de `x` em radianos | `PRINT ATN(1)*4` → `3.14159` |

### Manipulação de Strings

| Função | Descrição | Exemplo |
| --- | --- | --- |
| `LEN(s$)` | Comprimento da string `s$` | `PRINT LEN("6502")` → `4` |
| `STR$(x)` | Converte número `x` em string | `PRINT STR$(123)` |
| `VAL(s$)` | Converte prefixo numérico de `s$` em número | `PRINT VAL("42ABC")` → `42` |
| `ASC(s$)` | Código ASCII do primeiro caractere de `s$` | `PRINT ASC("A")` → `65` |
| `CHR$(n)` | Caractere ASCII correspondente ao código `n` (`0`–`255`) | `PRINT CHR$(65)` → `A` |
| `LEFT$(s$,n)` | Primeiros `n` caracteres de `s$` | `PRINT LEFT$("BASIC",3)` → `BAS` |
| `RIGHT$(s$,n)` | Últimos `n` caracteres de `s$` | `PRINT RIGHT$("BASIC",2)` → `IC` |
| `MID$(s$,p[,n])` | Substring a partir da posição `p` (base 1), com tamanho opcional `n` | `PRINT MID$("BASIC",2,3)` → `ASI` |

### Sistema e Memória

| Função | Descrição | Exemplo |
| --- | --- | --- |
| `FRE(x)` | Bytes livres de RAM (força coleta de lixo de strings) | `PRINT FRE(0)` |
| `POS(x)` | Coluna atual do cursor na linha (`0` a `WIDTH-1`) | `PRINT POS(0)` |
| `PEEK(end)` | Lê o byte (`0`–`255`) no endereço decimal `end` | `PRINT PEEK(65532)` |
| `USR(x)` | Chama rotina em linguagem de máquina cujo endereço está no vetor `USR` (padrão aponta para `IQERR` / `?FC`) | `PRINT USR(0)` |

---

## 6. Códigos de Erro (`CONFIG_SMALL_ERROR`)

Esta build usa mensagens compactas de 2 caracteres no formato `?<COD> ERROR [IN <linha>]`:

| Código | Significado | Causa Comum |
| --- | --- | --- |
| `?NF` | `NEXT WITHOUT FOR` | `NEXT` sem `FOR` correspondente ou ordem invertida |
| `?SN` | `SYNTAX` | Erro de sintaxe ou comando em minúsculas |
| `?RG` | `RETURN WITHOUT GOSUB` | `RETURN` executado sem `GOSUB` ativo |
| `?OD` | `OUT OF DATA` | `READ` além do total de itens em `DATA` |
| `?FC` | `ILLEGAL QUANTITY` | Argumento fora da faixa (ex.: `SQR(-1)`, `POKE 0,300`) |
| `?OV` | `OVERFLOW` | Resultado numérico excede o limite de ponto flutuante |
| `?OM` | `OUT OF MEMORY` | Memória esgotada (programa/variáveis/pilha) |
| `?US` | `UNDEF'D STATEMENT` | `GOTO`/`GOSUB`/`RUN` para número de linha inexistente |
| `?BS` | `BAD SUBSCRIPT` | Índice de array negativo ou maior que o dimensionado |
| `?DD` | `REDIM'D ARRAY` | `DIM` executado duas vezes para o mesmo array |
| `?/0` | `DIVISION BY ZERO` | Divisão por `0` |
| `?ID` | `ILLEGAL DIRECT` | Comando proibido em modo direto (ex.: `INPUT`, `DEF`) |
| `?TM` | `TYPE MISMATCH` | String atribuída a variável numérica ou vice-versa |
| `?LS` | `STRING TOO LONG` | String resultante excede 255 caracteres |
| `?ST` | `FORMULA TOO COMPLEX` | Expressão ou parênteses aninhados demais |
| `?CN` | `CAN'T CONTINUE` | `CONT` após edição do programa ou erro fatal |
| `?UF` | `UNDEF'D FUNCTION` | Chamada a `FN<letra>` não definida com `DEF FN` |

---

## 7. Comandos Ausentes nesta Variante (`osi` + `CONFIG_SMALL`)

Para evitar dúvidas ao portar listagens de Commodore 64/PET ou Apple II, os seguintes tokens **não** existem nesta ROM:
- `GET` (desabilitado por `CONFIG_SMALL` — use `INPUT` ou `PEEK(65281)`/`WAIT 65282,1`)
- `SYS`, `OPEN`, `CLOSE`, `CMD`, `PRINT#`, `INPUT#`, `VERIFY` (específicos de Commodore KERNAL/disco)
- `CLR` (nesta build o comando chama-se `CLEAR`)

---

## 8. Exemplos Prontos

### Sequência de Fibonacci
```basic
10 A=0 : B=1
20 FOR I=1 TO 15
30 PRINT A;
40 C=A+B : A=B : B=C
50 NEXT I
60 PRINT
RUN
```

### Jogo de Adivinhação (`RND` + `INPUT`)
```basic
10 S=INT(RND(1)*20)+1
20 PRINT "ADIVINHE DE 1 A 20"
30 INPUT "PALPITE";P
40 IF P<S THEN PRINT "MAIOR" : GOTO 30
50 IF P>S THEN PRINT "MENOR" : GOTO 30
60 PRINT "ACERTOU!"
RUN
```

### Escrita Direta no Registrador MMIO `OUTCH` (`65280`)
```basic
10 FOR C=65 TO 90
20 POKE 65280,C
30 NEXT C
40 PRINT
RUN
```
