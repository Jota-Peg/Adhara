import type { Pack } from './translate';

export const ptBR: Pack = {
  // File actions
  'Show cards connected by arrows and the project’s automatic memory, even when no file links to it.':
    'Mostrar os cartões ligados por setas e a memória automática do projeto, mesmo quando nenhum arquivo aponta para ela.',
  'With arrows': 'Com setas',
  'Linked cards ({count}) and memory': 'Com setas · {count} + memória',
  '{count} + memory': '{count} + memória',
  'No other file links to {count} file. | No other file links to {count} files.':
    '{count} arquivo não recebe links de outros arquivos. | {count} arquivos não recebem links de outros arquivos.',
  'These totals cover project files. External Claude Code memory appears separately on the map.':
    'Os totais incluem só os arquivos dos projetos. A memória externa do Claude Code aparece à parte no mapa.',
  'Project summary': 'Resumo do projeto',
  'The last commit contains this file. Git can restore that version. Later edits will be lost.':
    'O Git pode recuperar a versão deste arquivo que está no último commit. Mudanças posteriores serão perdidas.',
  'This file is not in the last commit. Git may have no copy.':
    'Este arquivo não está no último commit. O Git pode não ter uma cópia.',
  'No other file links to {count} file in {project}. | No other file links to {count} files in {project}.':
    'Em {project}, {count} arquivo não recebe links de outros arquivos. | Em {project}, {count} arquivos não recebem links de outros arquivos.',
  'Memory file path': 'Caminho do arquivo de memória',
  'Memory folder and path': 'Pasta e caminho da memória',
  '{count} item without arrows | {count} items without arrows':
    '{count} item sem setas | {count} itens sem setas',
  'Counts files, folders and reference groups on this map. Automatic memory is shown separately.':
    'Conta arquivos, pastas e grupos de referências neste mapa. A memória automática aparece à parte.',
  'Automatic · external': 'Automática · externa',
  'Automatic · in project': 'Automática · no projeto',
  '{from} links to {to}': '{from} aponta para {to}',
  'References between these memory files': 'Referências entre estes arquivos de memória',
  'Blank line': 'Linha em branco',
  'Final newline': 'Quebra de linha no fim',
  'Requires approval': 'Exige aprovação',
  'Press Ctrl+End then Enter to add a line and keep the final newline.':
    'Pressione Ctrl+End e depois Enter para acrescentar uma linha e manter a quebra no fim.',
  'Staged means Git has set this change aside. Leave the file unchecked to keep it for another commit.':
    'Preparado significa que o Git já separou a mudança. Deixe o arquivo desmarcado para outro commit.',
  'See the lines that connect this file to others': 'Ver as linhas que ligam este arquivo a outros',
  'Agent or convention': 'Agente ou convenção',
  'No exclusions': 'Nenhuma exclusão',
  'See Structure for files without a loading rule.':
    'Veja na Estrutura os arquivos sem regra de carregamento.',
  'Add a final newline': 'Adicionar quebra de linha no fim',
  'No Git repository found for {project}': 'Nenhum repositório Git encontrado para {project}',
  'Could not reach Adhara to read the changes. No files were changed.':
    'Não foi possível conectar ao Adhara para ler as alterações. Nenhum arquivo foi alterado.',
  'If the file is in the last commit, you can recover that version with Git. Later edits will be lost.':
    'Se o arquivo estiver no último commit, você poderá recuperar aquela versão com o Git. As edições posteriores serão perdidas.',
  'Trace from here': 'Traçar a partir daqui',
  'Trace to here': 'Traçar até aqui',
  'No Git': 'Sem Git',
  'Git has set this version aside for a commit. It is included here only if checked.':
    'O Git já separou esta versão para um commit. Ela só entra neste se você marcar o arquivo.',
  'You can edit and save without Git. To commit, open a project in a Git repository.':
    'Você pode editar e salvar sem Git. Para criar commits, abra um projeto em um repositório Git.',
  'Git unavailable in {project}': 'Git indisponível em {project}',
  'partial comparison': 'comparação parcial',
  'Session in {folder}': 'Sessão em {folder}',
  'Folder map': 'Mapa da pasta',
  'Show folder map': 'Ver mapa da pasta',
  'Open folder {name}': 'Abrir pasta {name}',
  'Edit link': 'Editar link',
  'Edit link before commit': 'Editar link antes do commit',
  'Staged': 'Preparado',
  'Status at the last Git review': 'Estado na última revisão do Git',
  'Edit {name} at line {line}': 'Editar {name} na linha {line}',
  'Focus': 'Foco',
  'The map is focused on {file}. Choose the folder map to see all items.':
    'O mapa mostra as relações de {file}. Volte ao mapa da pasta para ver todos os itens.',
  '{count} file committed | {count} files committed':
    '{count} arquivo incluído no commit | {count} arquivos incluídos no commit',
  'Adhara keeps no backup. Git recovery is unavailable in this project.':
    'O Adhara não guarda cópias. A recuperação pelo Git não está disponível neste projeto.',
  'Compare scans': 'Comparar leituras',
  'Changes have been updated. Select the files again.':
    'A lista foi atualizada. Selecione os arquivos de novo.',
  '{count} broken link to a file selected for deletion | {count} broken links to files selected for deletion':
    '{count} link sem destino com esta exclusão | {count} links sem destino com estas exclusões',
  '1 file in commit {hash}': '1 arquivo no commit {hash}',
  '{recorded} of {count} files in commit {hash}': '{recorded} de {count} arquivos no commit {hash}',
  'Review pending changes in Git': 'Ver pendências no Git',
  'This list compares scans. Open Git to review pending changes.':
    'Esta lista compara leituras. Veja pendências em Git.',
  'Deleted in commit {hash}': 'Excluído no commit {hash}',
  'Since the saved scan, including changes already committed.':
    'Desde a leitura salva, incluindo o que já entrou em commits.',
  '{count} file not committed | {count} files not committed':
    '{count} arquivo não incluído no commit | {count} arquivos não incluídos no commit',
  'Show files': 'Ver arquivos',
  'Final newline added': 'Quebra de linha no fim adicionada',
  'Final newline removed': 'Quebra de linha no fim removida',
  'Files ({count})': 'Arquivos ({count})',
  'Internal links ({count})': 'Links internos ({count})',
  'Which files are listed?': 'Quais arquivos aparecem?',
  'Listing {shown} of {count} Git change in this project | Listing {shown} of {count} Git changes in this project':
    'Lista com {shown} de {count} alteração no projeto | Lista com {shown} de {count} alterações no projeto',
  'Git reports no other changes in this project. Ignored files and submodules are excluded.':
    'O Git não encontrou outras alterações neste projeto. Arquivos ignorados e submódulos ficam de fora.',
  'The list shows Markdown, supported JSON and tracked deletions. The total also counts changes to other file types.':
    'A lista mostra Markdown, JSON compatível e exclusões de arquivos versionados. O total inclui também mudanças em outros tipos de arquivo.',
  '{count} other Git change in this project stays out of this commit. | {count} other Git changes in this project stay out of this commit.':
    '{count} outra alteração do projeto fica fora deste commit. | {count} outras alterações do projeto ficam fora deste commit.',
  'Undo covers the last save in this window. Adhara keeps no version history.':
    'Você pode desfazer o último salvamento nesta janela. O Adhara não mantém histórico de versões.',
  '<b>Audit</b> finds broken links. <b>Compare scans</b> shows how files have changed since the saved scan. Review and commit locally in <b>Git</b>.':
    'A <b>Auditoria</b> detecta links quebrados. <b>Comparar leituras</b> mostra o que mudou nos arquivos desde a leitura salva. Revise e crie commits locais em <b>Git</b>.',
  'Preview is available for UTF-8 text up to 256 KiB.':
    'A prévia aceita texto em UTF-8 de até 256 KiB.',
  'File differences': 'Diferenças no arquivo',
  'Staged · {lines}': 'Preparado · {lines}',
  'Staged changes': 'Alterações preparadas',
  'Staged changes · matches disk': 'Alterações preparadas · idênticas ao arquivo no disco',
  'Unstaged changes': 'Alterações não preparadas',
  'Back to editing': 'Voltar a editar',
  'Last commit · {lines}': 'Último commit · {lines}',
  'On disk · {lines}': 'No disco · {lines}',
  'lines {from}–{to}': 'linhas {from}–{to}',
  'Open {name} at line {line}': 'Abrir {name} na linha {line}',
  'No entries': 'Sem itens',
  '{count} card | {count} cards': '{count} cartão | {count} cartões',
  'Back to commit': 'Voltar ao commit',
  'Local commit · {project}': 'Commit local de {project}',
  'Claude Code uses AGENTS.md because it found no CLAUDE.md, .claude/CLAUDE.md or CLAUDE.local.md in this folder or its parents.':
    'O Claude Code usa o AGENTS.md porque não encontrou CLAUDE.md, .claude/CLAUDE.md nem CLAUDE.local.md nesta pasta ou nas pastas superiores.',
  'Your instructionFiles setting lets Claude Code load both AGENTS.md and CLAUDE.md.':
    'Sua configuração de instructionFiles permite que o Claude Code carregue tanto AGENTS.md quanto CLAUDE.md.',
  'Allow editing to commit…': 'Permitir edição para o commit…',
  'You can review changes without editing permission. Creating a commit requires permission.':
    'Você pode revisar as alterações sem permitir a edição. A permissão só é necessária para criar o commit.',
  'Show changes for {file}': 'Ver mudanças de {file}',
  'Last commit': 'Último commit',
  'Last commit made in this Adhara session': 'Último commit criado nesta sessão do Adhara',
  '{file} was left staged': '{file} ficou preparado para outro commit',
  'A message is required to commit': 'Digite uma mensagem para criar o commit',
  'Summary of {project}': 'Resumo de {project}',
  'Review Git changes in {project}': 'Revisar no Git de {project}',
  'This permission lets you delete files. Removing instructions, skills or hooks can change how agents work.':
    'Com a edição ligada, você pode excluir arquivos. Remover instruções, skills ou hooks pode mudar o comportamento dos agentes.',
  'This file contains instructions for agents. Deleting it can change their behavior.':
    'Este arquivo contém instruções para os agentes. A exclusão pode mudar o comportamento deles.',
  'Allow editing in {project}?': 'Permitir edição em {project}?',
  'Allow a one-time deletion?': 'Permitir uma única exclusão?',
  'Allow once': 'Permitir uma vez',
  'This permission covers only this file. Editing stays off. You can review the impact and cancel in the next step.':
    'A permissão vale só para este arquivo. A edição continua desligada. Na próxima etapa, você pode conferir as consequências e cancelar.',
  'Review the deletion again.': 'A autorização expirou. Reabra a exclusão para conferir o arquivo.',
  'You will return to your selection before confirming the commit.':
    'Você voltará à seleção de arquivos antes de confirmar o commit.',
  'Current project': 'Projeto atual',
  'Comparing with the previous version': 'Comparando com a versão anterior',
  '{count} change in this project | {count} changes in this project':
    '{count} alteração no projeto | {count} alterações no projeto',
  'vs. previous version on disk': 'vs. versão anterior',
  'You confirm each deletion.': 'Você confirma cada exclusão.',
  'Claude Code links this memory to {project} automatically, even without a link in a file.':
    'O Claude Code associa esta memória a {project} automaticamente, mesmo sem um link nos arquivos.',
  'Claude Code memory': 'Memória · Claude Code',
  'No memory files found.': 'Nenhum arquivo de memória.',
  'The file has changed. Review the new version before deleting.':
    'O arquivo mudou. Confira a nova versão antes de excluir.',
  'Delete {name}?': 'Excluir {name}?',
  'This permanently deletes the file from disk. Adhara cannot undo it.':
    'O arquivo será excluído do disco. Não é possível desfazer a exclusão pelo Adhara.',
  '{count} other file links here. Its links will break. | {count} other files link here. Their links will break.':
    '{count} outro arquivo ficará com referências sem destino. | {count} outros arquivos ficarão com referências sem destino.',
  'The saved note stays with this path.': 'A anotação salva continua associada a este caminho.',
  'Unsaved edits and note drafts for this file will be lost.':
    'As edições e anotações não salvas deste arquivo serão perdidas.',
  'Checking the file…': 'Conferindo o arquivo…',
  'Deleting…': 'Excluindo…',
  'Delete file': 'Excluir arquivo',
  'Added file': 'Novo',
  'Partially staged': 'Parcialmente preparado',
  '{status} · staged': '{status} · preparado',
  'Included in this commit': 'Entra neste commit',
  'Not in this commit': 'Fora deste commit',
  'Switch to a branch in Git before committing.':
    'Selecione uma branch no Git antes de criar o commit.',
  'Remove partially staged files from the staging area or commit them in Git first.':
    'No Git, faça o commit dos arquivos parcialmente preparados ou retire-os da área de preparação.',
  'Modified': 'Modificado',
  'Deleted': 'Excluído',
  'Git recovery is unavailable in this project.':
    'A recuperação pelo Git não está disponível neste projeto.',
  'No response from Git. Check the history before trying again.':
    'O Git não respondeu. Confira o histórico antes de tentar de novo.',
  'Review and commit · {project}': 'Revisar e criar commit · {project}',
  'Refresh changes': 'Atualizar alterações',
  'Checking Git changes…': 'Consultando o Git…',
  'Edited and saved in this window. Open Git to check pending changes.':
    'Editado e salvo nesta janela. Abra o Git para consultar as pendências.',
  'Choose the files for this commit.': 'Escolha os arquivos deste commit.',
  'Changes made here are preselected.': 'Marcamos as mudanças feitas aqui.',
  '“Staged” means Git has set the changes aside. Leave them unchecked to keep them for another commit.':
    '“Preparado” indica que o Git já separou a mudança. Deixe o arquivo desmarcado para outro commit.',
  'Commit message': 'Mensagem do commit',
  'No saved document changes or file deletions to commit.':
    'Não há documentos alterados ou arquivos excluídos para incluir no commit.',
  'Open draft': 'Abrir rascunho',
  'Open draft of {file}': 'Abrir rascunho de {file}',
  'Save your drafts before including them in a commit.':
    'Salve os rascunhos antes de incluí-los no commit.',
  'Committing…': 'Criando commit…',
  'Commit': 'Criar commit',
  'The file was deleted. Rescan to update the view.':
    'O arquivo foi excluído. Releia o projeto para atualizar a tela.',
  'Deletion unconfirmed. Rescan before trying again.':
    'Exclusão não confirmada. Releia o projeto antes de tentar novamente.',
  'File deleted, but the disk could not confirm the change.':
    'Arquivo excluído, mas o disco não confirmou a alteração.',
  '{name} deleted': '{name} excluído',
  'Review Git changes': 'Revisar no Git',
  'Git commit…': 'Criar commit no Git…',
  'Delete file…': 'Excluir arquivo…',
  'Git commit in {project}': 'Commit no Git em {project}',
  'Committed {hash} to {branch}': 'Commit {hash} criado em {branch}',
  // Top bar
  'More': 'Mais',
  'Show inspector': 'Mostrar inspetor',
  'Hides the explorer': 'Recolhe o explorador',
  'Hides the inspector': 'Recolhe o inspetor',
  'Show explorer and hide inspector · Ctrl+B': 'Mostrar explorador e recolher inspetor · Ctrl+B',
  'File actions for {name}': 'Ações do arquivo {name}',
  'Hide inspector': 'Recolher inspetor',
  'Show explorer': 'Mostrar explorador',
  'Hide explorer': 'Recolher explorador',
  'Show panels': 'Mostrar painéis',
  'Hide panels': 'Recolher painéis',
  'Reset layout': 'Restaurar disposição',
  'This file has staged changes in Git. Deleting it leaves those changes staged. Any edits since staging will be lost.':
    'Este arquivo tem mudanças preparadas no Git. Elas continuarão preparadas após a exclusão. As edições feitas depois da preparação serão perdidas.',
  'Dates': 'Datas',
  '{count} info': '{count} info',
  'Switch to Portuguese': 'Mudar para português',
  'Switch to English': 'Mudar para inglês',
  'Switch to light theme': 'Ativar tema claro',
  'Switch to dark theme': 'Ativar tema escuro',
  'Show the interface in Portuguese': 'Mostrar a interface em português',
  'Show the interface in English': 'Mostrar a interface em inglês',
  'Quick tour': 'Tour rápido',
  'Available with a project on screen': 'Disponível com um projeto na tela',
  'Help': 'Ajuda',
  // Tour
  '<b>Structure</b> lists folders and files. On the <b>Map</b>, select a file card to focus on its links. <b>Context</b> shows what each agent loads.':
    'A <b>Estrutura</b> lista pastas e arquivos. No <b>Mapa</b>, clique no cartão de um arquivo para focar nos links dele. O <b>Contexto</b> mostra o que cada agente carrega.',
  '<b>Trace</b>: a path between two files. <b>Audit</b>: the observations. <b>Compare scans</b>: changes since the saved scan. <b>Map filters</b>: choose which files to show.':
    '<b>Caminho</b>: entre dois arquivos. <b>Auditoria</b>: as observações. <b>Comparar leituras</b>: o que mudou desde a leitura salva. <b>Filtros do mapa</b>: escolha quais arquivos mostrar.',
  'Open <b>Summary</b> to see how many files Adhara read and how many references it found.':
    'Abra o <b>Resumo</b> para ver quantos arquivos o Adhara leu e quantas referências encontrou.',
  'Open <b>More</b> for panels, <b>Quick tour</b> and <b>Help</b>. Theme and language are also in the top bar.':
    'Abra <b>Mais</b> para ver os painéis, o <b>Tour rápido</b> e a <b>Ajuda</b>. Tema e idioma também ficam na barra superior.',
  '{step} of {total}': '{step} de {total}',
  'Skip': 'Pular',
  'Previous': 'Anterior',
  'Next': 'Próximo',
  'Done': 'Concluir',
  'Explorer': 'Explorador',
  'Explorer shown · Ctrl+B hides it': 'Explorador aberto · Ctrl+B recolhe',
  'Explorer hidden · Ctrl+B shows it': 'Explorador recolhido · Ctrl+B mostra',

  // Model
  'Instructions': 'Instruções',
  'Skill': 'Skill',
  'Manifest': 'Manifesto',
  'Memory': 'Memória',
  'File': 'Arquivo',
  '[kind] Folder': 'Pasta',
  'Reference': 'Referência',
  'Symlink': 'Link simbólico',
  'Markdown link': 'Link Markdown',
  'Reference link': 'Link por referência',
  'Written path': 'Caminho escrito',
  '@ import': 'Importação @',
  'Manifest metadata': 'Metadado de manifesto',
  'Declared relation': 'Relação declarada',
  'Hook': 'Hook',
  'Found': 'Localizado',
  'Missing': 'Ausente',
  'Outside open projects': 'Fora dos projetos abertos',
  'In unread folder': 'Em pasta não lida',
  'In excluded folder': 'Em pasta excluída',
  'Not followed': 'Não seguido',
  'Declared outside the package': 'Declarado fora do pacote',
  'Unverified': 'Não verificado',
  'by the name declared in the frontmatter': 'pelo nome declarado no frontmatter',
  "by the Skill's root": 'pela raiz da skill',
  'by the open project': 'pelo projeto aberto',
  'by the open project, ./ read from the root': 'pelo projeto aberto, ./ lido a partir da raiz',
  'by the open project, ../ read from the root': 'pelo projeto aberto, ../ lido a partir da raiz',
  'The target belongs to another project: the nearest folder with AGENTS.md or CLAUDE.md above it is neither that of the source nor one above or below it.':
    'O destino pertence a outro projeto: a pasta mais próxima com AGENTS.md ou CLAUDE.md acima dele não é a da origem, nem uma acima ou abaixo dela.',
  'by adding the extension': 'acrescentando a extensão',
  'by unique name': 'por nome único',
  'by unique suffix': 'por sufixo único',
  'by unique name in the Skill itself': 'por nome único na própria skill',
  'by unique suffix in the Skill itself': 'por sufixo único na própria skill',
  'Wikilink without a folder resolved by the only Markdown file that declares that name (name:) in its own frontmatter, before any search by file name: it is the identity declared by the target, not a guess by name.':
    'Wikilink sem pasta resolvido pelo único arquivo Markdown que declara esse nome (name:) no próprio frontmatter, antes de qualquer busca pelo nome de arquivo: é a identidade declarada pelo destino, não um palpite por nome.',
  "The path does not exist from the source file's folder; it was resolved from the folder of the nearest SKILL.md.":
    'O caminho não existe a partir da pasta do arquivo de origem; foi resolvido a partir da pasta do SKILL.md mais próximo.',
  "The path does not exist from the source file's folder; it was resolved from the open project that contains the source.":
    'O caminho não existe a partir da pasta do arquivo de origem; foi resolvido a partir do projeto aberto que contém a origem.',
  "A ./ mention that does not exist from the source file's folder; it was resolved from the open project, like a working directory. A ./ Markdown link has no such fallback.":
    'Menção ./ que não existe a partir da pasta do arquivo de origem; foi resolvida a partir do projeto aberto, como um diretório de trabalho. Um link Markdown ./ não tem esse recuo.',
  "A ../ mention that does not exist from the source file's folder; it was resolved from an open project that contains the source, like a working directory. A ../ Markdown link has no such fallback.":
    'Menção ../ que não existe a partir da pasta do arquivo de origem; foi resolvida a partir de um projeto aberto que contém a origem, como um diretório de trabalho. Um link Markdown ../ não tem esse recuo.',
  'A Markdown link without an extension that does not exist as written; it was resolved by the Markdown file with that name and the .md or .markdown extension, in the same folder.':
    'Link Markdown sem extensão que não existe como foi escrito; foi resolvido pelo arquivo Markdown com esse nome e a extensão .md ou .markdown, na mesma pasta.',
  'The path does not exist from the source nor from the open projects; a single file listed in the root of the source has that name. Check that it is the intended target.':
    'O caminho não existe a partir da origem nem dos projetos abertos; um único arquivo listado na raiz da origem tem esse nome. Confira se é o destino pretendido.',
  'The path does not exist from the source nor from the open projects; a single file listed in the root of the source ends with that path. Check that it is the intended target.':
    'O caminho não existe a partir da origem nem dos projetos abertos; um único arquivo listado na raiz da origem termina com esse caminho. Confira se é o destino pretendido.',
  'The path does not exist from the source nor from the open projects; a single file with that name exists inside the source Skill itself, even though there are namesakes in other Skills. Check that it is the intended target.':
    'O caminho não existe a partir da origem nem dos projetos abertos; um único arquivo com esse nome existe dentro da própria skill de origem, mesmo havendo homônimos em outras skills. Confira se é o destino pretendido.',
  'The path does not exist from the source nor from the open projects; a single file inside the source Skill itself ends with that path, even though there are others in other Skills. Check that it is the intended target.':
    'O caminho não existe a partir da origem nem dos projetos abertos; um único arquivo dentro da própria skill de origem termina com esse caminho, mesmo havendo outros em outras skills. Confira se é o destino pretendido.',
  'by an unrecognized mode ({mode})': 'por um modo não reconhecido ({mode})',
  "Resolution mode not recognized by this version of the interface; the target did not come from the source file's folder. Check that it is the intended target.":
    'Modo de resolução não reconhecido por esta versão da interface; o destino não veio da pasta do arquivo de origem. Confira se é o destino pretendido.',
  'Generated at runtime': 'Gerado na execução',
  'Local file': 'Arquivo local',
  'Entry': 'Entrada',
  'Implicit load': 'Carga implícita',
  'does not exist': 'não existe',
  'declared outside the package': 'declarado fora do pacote',
  'outside': 'de fora',
  'outside open projects': 'fora dos projetos abertos',
  'in unread folder': 'em pasta não lida',
  'in excluded folder': 'em pasta excluída',
  'unverified': 'não verificado',

  // Observations
  'Broken reference': 'Referência ausente',
  'The referenced file does not exist at the written path or in the other places the reader looks.':
    'O arquivo citado não existe no caminho escrito nem nos outros lugares onde o leitor procura.',
  'Ambiguous reference': 'Referência ambígua',
  'What is written matches more than one file of the project, and the reader picks none.':
    'O que está escrito corresponde a mais de um arquivo do projeto, e o leitor não escolhe nenhum.',
  'Target above the open project': 'Destino acima do projeto aberto',
  'The referenced file is not in the open project, but exists in a folder above it.':
    'O arquivo citado não está no projeto aberto, mas existe numa pasta acima dele.',
  'Unverified absence': 'Ausência não verificada',
  'The reader did not find the target, but did not read everything that could contain it; the absence is not certain.':
    'O leitor não achou o destino, mas não leu tudo o que poderia contê-lo; a ausência não é certa.',
  'Invalid reference': 'Referência inválida',
  'The reference is not a valid path, so no file can be found by it.':
    'A referência não tem forma de caminho válido, e nenhum arquivo pode ser achado por ela.',
  'Invalid manifest': 'Manifesto inválido',
  'agent-architecture.json has a part outside the expected format, which the scan ignored.':
    'O agent-architecture.json tem uma parte fora do formato esperado, que a leitura ignorou.',
  'Manifest does not match the links': 'Manifesto diverge dos links',
  'A relation of agent-architecture.json has no link in the source file, or a link between its objects is missing from the relations.':
    'Uma relação do agent-architecture.json não tem link no arquivo de origem, ou um link entre objetos dele falta nas relações.',
  'Unchecked relation': 'Relação não conferida',
  'The reader did not compare this relation of agent-architecture.json with the links: something in it or in its source was not read or resolved.':
    'O leitor não comparou esta relação do agent-architecture.json com os links: algo dela ou da origem não foi lido ou resolvido.',
  'No entry point': 'Sem ponto de entrada',
  'There is no AGENTS.md or CLAUDE.md in this open project.':
    'Não há AGENTS.md nem CLAUDE.md neste projeto aberto.',
  'Scope pattern with no effect': 'Padrão de escopo sem efeito',
  'A pattern of the scope declaration absorbed no reference and matched no file.':
    'Um padrão da declaração de escopo não absorveu nenhuma referência nem casou com algum arquivo.',
  'Excluded folder read': 'Pasta excluída lida',
  'An exclude pattern of the scope declaration matches a folder a harness reads, so the scan reads it.':
    'Um padrão de exclusão da declaração de escopo casa com uma pasta que um harness lê, e a leitura a mantém.',
  'Expected mark with no effect': 'Marcação esperada sem efeito',
  'A mark of the expected list of agent-architecture.json took no observation: none matched it, or an earlier mark took them first.':
    'Uma marcação da lista expected do agent-architecture.json não tomou nenhuma observação: nenhuma casou com ela, ou uma marcação anterior as tomou antes.',
  'Scan limit': 'Limite de leitura',
  'Part of the material was not read because of a limit on items, text size or relations.':
    'Parte do material não foi lida por um limite de itens, de tamanho de texto ou de relações.',
  'Read failure': 'Falha de leitura',
  'The item was listed but could not be read (permission, encoding or special type).':
    'O item foi listado, mas não pôde ser lido (permissão, codificação ou tipo especial).',
  'Partial scan': 'Leitura parcial',
  'A limit or a read failure occurred, and the absence of an observation is not conclusive.':
    'Houve limite ou falha de leitura, e a falta de uma observação não é conclusiva.',
  'Referenced name with no file': 'Nome citado sem arquivo',
  'A name written without a folder matches no file of the project; it may be intentional.':
    'Um nome escrito sem pasta não corresponde a nenhum arquivo do projeto; pode ser intencional.',
  'File not reached by following links': 'Os links não chegam a este arquivo',
  'Adhara followed the links from the project’s starting files and did not reach this file.':
    'O Adhara seguiu os links dos arquivos iniciais do projeto e não chegou a este arquivo.',
  'Symlink listed; the scan does not follow its target or read its content.':
    'Link simbólico listado; o leitor não segue o destino nem lê o conteúdo dele.',
  'Resolved by unique name': 'Resolvida por nome único',
  'The reference was resolved by the only file of the project with that name, not by the written path.':
    'A referência foi resolvida pelo único arquivo do projeto com esse nome, não pelo caminho escrito.',
  'Resolved by unique suffix': 'Resolvida por sufixo único',
  'The reference was resolved by the only file of the project that ends with the written path.':
    'A referência foi resolvida pelo único arquivo do projeto que termina com o caminho escrito.',
  './ mention resolved from the root': 'Menção ./ resolvida pela raiz',
  'A ./ mention that does not exist from the folder of the file was found from the open project.':
    'Uma menção ./ que não existe a partir da pasta do arquivo foi achada a partir do projeto aberto.',
  'Resolved in another project': 'Resolvida em outro projeto',
  'The reference was resolved by the only file with that name, which belongs to another project of the open folder.':
    'A referência foi resolvida pelo único arquivo com esse nome, que pertence a outro projeto da pasta aberta.',
  '../ mention resolved from the root': 'Menção ../ resolvida pela raiz',
  'A ../ mention that does not exist from the folder of the file was found from the open project.':
    'Uma menção ../ que não existe a partir da pasta do arquivo foi achada a partir do projeto aberto.',
  'Link resolved by adding the extension': 'Link resolvido acrescentando a extensão',
  'A link without an extension was resolved by the Markdown file with that name in the same folder.':
    'Um link sem extensão foi resolvido pelo arquivo Markdown com esse nome na mesma pasta.',
  'Absorbed by the declared scope': 'Absorvida pelo escopo declarado',
  'The target does not exist in the project, and a pattern of the scope declaration absorbed it.':
    'O destino não existe no projeto, e um padrão da declaração de escopo o absorveu.',
  'Hook script without permission to execute': 'Script de hook sem permissão de execução',
  'A hook of the Claude Code settings calls this script directly, and the file has no permission to execute.':
    'Um hook das configurações do Claude Code chama este script diretamente, e o arquivo não tem permissão de execução.',
  'Hook only in the local settings': 'Hook só nas configurações locais',
  'The hook is in .claude/settings.local.json, a file kept out of version control, and not in .claude/settings.json.':
    'O hook está em .claude/settings.local.json, arquivo mantido fora do controle de versão, e não em .claude/settings.json.',
  'Hook script outside the project': 'Script de hook fora do projeto',
  'A hook of the Claude Code settings runs a script outside the open project.':
    'Um hook das configurações do Claude Code roda um script fora do projeto aberto.',
  'Observation': 'Observação',
  'Observation code that this version of the interface does not recognize.':
    'Código de observação que esta versão da interface não reconhece.',
  'Name with several possible files': 'Nome com vários arquivos possíveis',
  'A name written without a folder matches several files of the project, and the reader picks none.':
    'Um nome escrito sem pasta corresponde a vários arquivos do projeto, e o leitor não escolhe nenhum.',
  'Problem': 'Problema',
  'Warning': 'Aviso',
  'Info': 'Informativo',
  '{count} problem | {count} problems': '{count} problema | {count} problemas',
  '{count} warning | {count} warnings': '{count} aviso | {count} avisos',
  '{count} info | {count} info': '{count} informativo | {count} informativos',
  '{items} and {last}': '{items} e {last}',
  '{counts}: {list}': '{counts}: {list}',
  '{counts} in the files of this project: {list}': '{counts} nos arquivos deste projeto: {list}',
  '{counts} in the files of this folder: {list}': '{counts} nos arquivos desta pasta: {list}',
  '{alerts} · {info}': '{alerts} · {info}',
  '[citation] Markdown link': 'link Markdown',
  'Markdown reference link': 'link Markdown por referência',
  'path mention': 'menção a caminho',
  '[citation] @ import': 'importação @',
  'manifest field': 'campo de manifesto',
  'relation declared in the manifest': 'relação declarada no manifesto',
  'inconclusive: partial scan': 'não conclusivo: leitura parcial',
  '{count} folder partly read | {count} folders partly read':
    '{count} pasta lida em parte | {count} pastas lidas em parte',
  '{count} unread | {count} unread': '{count} não lida | {count} não lidas',
  '{count} unread folder | {count} unread folders':
    '{count} pasta não lida | {count} pastas não lidas',
  'at least {count} item left out | at least {count} items left out':
    'pelo menos {count} item fora | pelo menos {count} itens fora',
  '{count} item left out | {count} items left out': '{count} item fora | {count} itens fora',
  'Limit of {budget} items per project: {parts}': 'Limite de {budget} itens por projeto: {parts}',
  '{count} entry or Skill file was left out, such as {example}. | {count} entry or Skill files were left out, such as {example}.':
    '{count} arquivo de entrada ou de skill ficou fora, como {example}. | {count} arquivos de entrada ou de skill ficaram fora, como {example}.',
  '{count} times → {target}': '{count} vezes → {target}',
  '{count} targets (threshold {threshold})': '{count} destinos (limiar {threshold})',
  '{count} targets': '{count} destinos',
  '{count} file: {files} | {count} files: {files}':
    '{count} arquivo: {files} | {count} arquivos: {files}',
  'May be intentional; does not prove runtime noise.':
    'Pode ser intencional; não comprova ruído de execução.',
  'A count does not prove inefficiency.': 'Quantidade não comprova ineficiência.',
  'Does not prove repetition when an agent runs.':
    'Não comprova repetição na execução de um agente.',
  'only {count} file without a path references it | only {count} files without a path reference it':
    'só {count} arquivo sem caminho o cita | só {count} arquivos sem caminho o citam',
  'orphan · no incoming links': 'órfão · não recebe links',
  '{first} and {second}': '{first} e {second}',
  "Looked only in {at} (with .md), the path from this file's folder.":
    'Procurou só em {at} (com .md), o caminho a partir da pasta deste arquivo.',
  "Looked only in {at}, the path from this file's folder.":
    'Procurou só em {at}, o caminho a partir da pasta deste arquivo.',
  'Looked for a project file that declares {declared}, then {at} (with .md) and, last, a single project Markdown file with that name.':
    'Procurou um arquivo do projeto que declare {declared}, depois {at} (com .md) e, por fim, um único Markdown do projeto com esse nome.',
  'Looked for a project file that declares {declared}, then {at}.':
    'Procurou um arquivo do projeto que declare {declared}, depois {at}.',
  'Looked only in {at}: the folder {first}/ exists next to this file.':
    'Procurou só em {at}: a pasta {first}/ existe ao lado deste arquivo.',
  "Looked in {at} (from this file's folder).":
    'Procurou em {at} (a partir da pasta deste arquivo).',
  'Looked in {at}.': 'Procurou em {at}.',
  "Looked in {at} (from this file's folder) and in {roots} (from the open project).":
    'Procurou em {at} (a partir da pasta deste arquivo) e em {roots} (a partir do projeto aberto).',
  'Looked only in {at} (anchored path).': 'Procurou só em {at} (caminho ancorado).',
  'Looked only in {at}, also with .md or .markdown (anchored path).':
    'Procurou só em {at}, também com .md ou .markdown (caminho ancorado).',
  "Looked in {at} from this file's folder, then from the Skill's folder and from the open project.":
    'Procurou em {at} a partir da pasta deste arquivo, depois a partir da pasta da skill e do projeto aberto.',
  "Looked in {at} from this file's folder, then from the open project.":
    'Procurou em {at} a partir da pasta deste arquivo, depois a partir do projeto aberto.',
  "Looked in {at} from this file's folder, then by the Skill's folder, by the open project and by a unique name or suffix in the project.":
    'Procurou em {at} a partir da pasta deste arquivo, depois pela pasta da skill, pelo projeto aberto e por nome ou sufixo único no projeto.',
  "Looked in {at} from this file's folder, then by the open project and by a unique name or suffix in the project.":
    'Procurou em {at} a partir da pasta deste arquivo, depois pelo projeto aberto e por nome ou sufixo único no projeto.',
  "Looked in {at} from this file's folder (also with .md or .markdown), then by the Skill's folder, by the open project and by a unique name or suffix in the project.":
    'Procurou em {at} a partir da pasta deste arquivo (também com .md ou .markdown), depois pela pasta da skill, pelo projeto aberto e por nome ou sufixo único no projeto.',
  "Looked in {at} from this file's folder (also with .md or .markdown), then by the open project and by a unique name or suffix in the project.":
    'Procurou em {at} a partir da pasta deste arquivo (também com .md ou .markdown), depois pelo projeto aberto e por nome ou sufixo único no projeto.',
  '{count} project file declares {declared} in the frontmatter.':
    '{count} arquivo do projeto declara {declared} no frontmatter.',
  '{count} project files declare {declared} in the frontmatter.':
    '{count} arquivos do projeto declaram {declared} no frontmatter.',
  '{total} project files match this name; the {listed} listed ones declare {declared} in the frontmatter.':
    '{total} arquivos do projeto correspondem a esse nome; os {listed} listados declaram {declared} no frontmatter.',
  '{count} project file matches this name. | {count} project files match this name.':
    '{count} arquivo do projeto corresponde a esse nome. | {count} arquivos do projeto correspondem a esse nome.',
  "Does not exist at {at} (from this file's folder); {count} project file matches what is written.":
    'Não existe em {at} (a partir da pasta deste arquivo); {count} arquivo do projeto corresponde ao que está escrito.',
  "Does not exist at {at} (from this file's folder); {count} project files match what is written.":
    'Não existe em {at} (a partir da pasta deste arquivo); {count} arquivos do projeto correspondem ao que está escrito.',
  '{count} of them was not listed, not read. | {count} of them were not listed, not read.':
    '{count} deles não foi listado, sem leitura. | {count} deles não foram listados, sem leitura.',
  'Exists {count} level above the open project, at {at}, in the repository {repository} (with .git); the scan only checked that it exists.':
    'Existe {count} nível acima do projeto aberto, em {at}, no repositório {repository} (com .git); o leitor só conferiu a existência.',
  'Exists {count} levels above the open project, at {at}, in the repository {repository} (with .git); the scan only checked that it exists.':
    'Existe {count} níveis acima do projeto aberto, em {at}, no repositório {repository} (com .git); o leitor só conferiu a existência.',
  'The manifest declares {from} → {to}, but the reader found no explicit link to the target in {from} (a code block does not count).':
    'O manifesto declara {from} → {to}, mas o leitor não achou em {from} um link explícito para o destino (bloco de código não conta).',
  '{from} has an explicit link to {to}, both are objects of {manifest}, and none of its relations goes from one to the other.':
    '{from} tem um link explícito para {to}, os dois são objetos de {manifest}, e nenhuma relação dele vai de um para o outro.',
  '{from} has an explicit link to {to}, both are objects of a manifest, and none of its relations goes from one to the other.':
    '{from} tem um link explícito para {to}, os dois são objetos de um manifesto, e nenhuma relação dele vai de um para o outro.',
  'The reader did not read the whole source file (size, inventory limit, unread folder or type not parsed).':
    'O leitor não leu o arquivo de origem inteiro (tamanho, limite de inventário, pasta não lida ou tipo não analisado).',
  'One end of the relation does not resolve to a definite file (symlink, unverifiable absence or several candidates); no link with its other end is reported as missing from the manifest.':
    'Uma ponta da relação não se resolve num arquivo certo (link simbólico, ausência não verificável ou vários candidatos); nenhum link com a outra ponta dela é dado como fora do manifesto.',
  'Neither end of the relation resolves to a definite file; no link it could be is reported as missing from the manifest.':
    'As duas pontas da relação não se resolvem num arquivo certo; nenhum link que ela possa ser é dado como fora do manifesto.',
  'One end of the relation is not a file path (address, anchor, placeholder, variable, wildcard or a path too long).':
    'Uma ponta da relação não é caminho de arquivo (endereço, âncora, marcador, variável, curinga ou caminho longo demais).',
  'One end of the relation is an agent-architecture.json, which is not a node of another manifest.':
    'Uma ponta da relação é um agent-architecture.json, que não é nó de outro manifesto.',
  'The source file has a link the reader did not resolve (symlink, unverifiable absence or candidates beyond those listed), and it may be the one of this relation.':
    'O arquivo de origem tem um link que o leitor não resolveu (link simbólico, ausência não verificável ou candidatos além dos listados), e ele pode ser o desta relação.',
  'The source file has an ambiguous reference, and the target is among the candidates.':
    'O arquivo de origem tem uma referência ambígua, e o destino está entre os candidatos.',
  'The source file has a link to a folder the reader does not read, and the target is in it.':
    'O arquivo de origem tem um link para uma pasta que o leitor não lê, e o destino está nela.',
  'The source file writes the path of the target as a link target in a form the reader does not extract (link text over several lines, target or title on another line).':
    'O arquivo de origem escreve o caminho do destino como destino de link numa forma que o leitor não extrai (texto do link em várias linhas, destino ou título em outra linha).',
  'Some unread Markdown file of this project may declare that name in the frontmatter.':
    'Algum Markdown não lido deste projeto pode declarar esse nome no frontmatter.',
  'The listing and the existence index reached the limit; the target may be in the unlisted part.':
    'A listagem e o índice de existência atingiram o limite; o destino pode estar na parte não listada.',
  'Followed the references from {count} starting point of the project and did not get here. | Followed the references from {count} starting points of the project and did not get here.':
    'Seguiu as referências a partir de {count} ponto de partida do projeto e não chegou aqui. | Seguiu as referências a partir de {count} pontos de partida do projeto e não chegou aqui.',

  // Partial scans
  'item limit': 'limite de itens',
  'text limit': 'limite de texto',
  'unreadable file': 'arquivo ilegível',
  'JSON beyond the depth read': 'JSON além da profundidade lida',
  'relation cap': 'teto de relações',
  'Partial scan ({causes})': 'Leitura parcial ({causes})',
  '{count} item not listed | {count} items not listed':
    '{count} item não listado | {count} itens não listados',
  '{count} file not read | {count} files not read':
    '{count} arquivo não lido | {count} arquivos não lidos',
  '{count} read failure | {count} read failures':
    '{count} falha de leitura | {count} falhas de leitura',
  '{count} file partly read | {count} files partly read':
    '{count} arquivo lido em parte | {count} arquivos lidos em parte',
  'at least {count} item not listed | at least {count} items not listed':
    'pelo menos {count} item não listado | pelo menos {count} itens não listados',
  'item limit of the scan': 'limite de itens da leitura',
  'larger than the size limit': 'acima do limite de tamanho',
  'beyond the text budget of the scan': 'além do limite de texto da leitura',
  'size limit or text budget': 'limite de tamanho ou de texto',
  'failed to open, list or decode': 'falha ao abrir, listar ou decodificar',
  '{count} relation left out | {count} relations left out':
    '{count} relação deixada de fora | {count} relações deixadas de fora',
  'limit of {max} relations': 'limite de {max} relações',
  'at least': 'pelo menos',

  // Expected observations
  'Mark as expected: {subject}': 'Marcar como esperada: {subject}',
  'Mark as expected': 'Marcar como esperada',
  'Reason (optional)': 'Motivo (opcional)',
  'Marking…': 'Marcando…',
  'Cancel': 'Cancelar',
  'Unmark': 'Desmarcar',
  'Marked as expected on {date}': 'Marcada como esperada em {date}',
  'In agent-architecture.json: <quote>{reason}</quote>':
    'Em agent-architecture.json: <quote>{reason}</quote>',
  'Marked as expected on {date}: <quote>{reason}</quote>':
    'Marcada como esperada em {date}: <quote>{reason}</quote>',
  '{date}: <quote>{reason}</quote>': '{date}: <quote>{reason}</quote>',
  '{date} (no reason)': '{date} (sem motivo)',
  '{action}: {subject}': '{action}: {subject}',

  // Diagnosis
  '{words}. View diagnosis': '{words}. Ver diagnóstico',
  '{words}. Open in the Audit': '{words}. Abrir na Auditoria',
  '{listed} of {total} candidates:': '{listed} de {total} candidatos:',
  'to reference this one, write <code>{suggestion}</code>':
    'para citar este, escreva <code>{suggestion}</code>',
  'is referenced by a reachable file; referencing the folder does not reach its files.':
    'é citada por um arquivo alcançado; citar a pasta não alcança os arquivos dela.',
  'Declare in project…': 'Declarar no projeto…',
  'Create <code>agent-architecture.json</code> in the root of {name} with this content:':
    'Crie <code>agent-architecture.json</code> na raiz de {name} com este conteúdo:',
  'The <code>agent-architecture.json</code> of {name} already exists, without the <code>scope</code> key: add this snippet to the top-level object, separated by a comma.':
    'O <code>agent-architecture.json</code> de {name} já existe, sem a chave <code>scope</code>: acrescente este trecho ao objeto de nível superior, separado por vírgula.',
  'The <code>scope</code> key of the <code>agent-architecture.json</code> of {name} is invalid and is being ignored (see the manifest observation): replace its value with this object, or fix it and add the pattern, without creating another <code>scope</code> key.':
    'A chave <code>scope</code> do <code>agent-architecture.json</code> de {name} é inválida e está sendo ignorada (veja a observação de manifesto): substitua o valor dela por este objeto, ou corrija-a e acrescente o padrão, sem criar outra chave <code>scope</code>.',
  'The <code>scope</code> key of the <code>agent-architecture.json</code> of {name} is invalid and is being ignored: replace its value with this object, or fix it and add the pattern, without creating another <code>scope</code> key.':
    'A chave <code>scope</code> do <code>agent-architecture.json</code> de {name} é inválida e está sendo ignorada: substitua o valor dela por este objeto, ou corrija-a e acrescente o padrão, sem criar outra chave <code>scope</code>.',
  'The <code>agent-architecture.json</code> of {name} already has the <code>scope</code> key, with no patterns: replace its value with this object, without creating another <code>scope</code> key.':
    'O <code>agent-architecture.json</code> de {name} já tem a chave <code>scope</code>, sem padrões: substitua o valor dela por este objeto, sem criar outra chave <code>scope</code>.',
  'Add this pattern to the <code>{kind}</code> list of the <code>scope</code> key of the <code>agent-architecture.json</code> of {name}.':
    'Acrescente este padrão à lista <code>{kind}</code> da chave <code>scope</code> do <code>agent-architecture.json</code> de {name}.',
  'The <code>scope</code> key of the <code>agent-architecture.json</code> of {name} exists, without the <code>{kind}</code> list: add this snippet inside it, separated by a comma.':
    'A chave <code>scope</code> do <code>agent-architecture.json</code> de {name} existe, sem a lista <code>{kind}</code>: acrescente este trecho dentro dela, separado por vírgula.',
  'The <code>agent-architecture.json</code> of {name} is not valid JSON and is being ignored: fix the file first and click Rescan; then the diagnosis shows the snippet to add.':
    'O <code>agent-architecture.json</code> de {name} não é um JSON válido e está sendo ignorado: corrija o arquivo antes e clique em Reler; depois o diagnóstico mostra o trecho a acrescentar.',
  'Could not read the <code>agent-architecture.json</code> of {name} (symlink, permission or size): check the file and click Rescan.':
    'Não foi possível ler o <code>agent-architecture.json</code> de {name} (link simbólico, permissão ou tamanho): confira o arquivo e clique em Reler.',
  'Alternative, in project {name}:': 'Alternativa, no projeto {name}:',
  'In project {name}:': 'No projeto {name}:',
  'Open agent-architecture.json of {name}': 'Abrir agent-architecture.json de {name}',
  'Copy the scope declaration snippet for {name}':
    'Copiar o trecho da declaração de escopo para {name}',
  'Copied': 'Copiado',
  'Copy hash': 'Copiar hash',
  'Copy': 'Copiar',
  'Snippet copied.': 'Trecho copiado.',
  'Could not copy; select the snippet.': 'Não foi possível copiar; selecione o trecho.',
  'Declare in project': 'Declarar no projeto',
  'The path has * or ?, which the v1 scope declaration treats as a wildcard; use Mark as expected.':
    'O caminho tem * ou ?, que a declaração de escopo v1 trata como curinga; use Marcar como esperada.',
  'The v1 scope declaration cannot say that a file is not meant for the agent; use Mark as expected.':
    'A declaração de escopo v1 não tem como dizer que um arquivo não é para o agente; use Marcar como esperada.',
  'The target is:': 'O destino é:',
  '<strong>No alternative in project {name}:</strong> the path from it has * or ?.':
    '<strong>Sem alternativa no projeto {name}:</strong> o caminho a partir dele tem * ou ?.',
  'File observations': 'Observações do arquivo',
  '{count} marked as expected | {count} marked as expected':
    '{count} marcada como esperada | {count} marcadas como esperadas',
  'Show file observations': 'Mostrar observações do arquivo',
  'Hide file observations': 'Ocultar observações do arquivo',
  'show': 'mostrar',
  'hide': 'ocultar',
  'Marked as expected': 'Marcadas como esperadas',
  'Highlight the line in the file': 'Destacar a linha no arquivo',
  'Go to line {line}': 'Ir para a linha {line}',
  'Close detail: {subject}': 'Fechar detalhe: {subject}',
  'View detail: {subject}': 'Ver detalhe: {subject}',
  '{text} · {note}': '{text} · {note}',
  'Show {count} more<span> · {left} left</span>':
    'Mostrar mais {count}<span> · faltam {left}</span>',

  // Audit
  'Problems': 'Problemas',
  'Warnings': 'Avisos',
  '[tab] Info': 'Informativos',
  'All': 'Todas',
  'Patterns': 'Padrões',
  'Reference cycle': 'Ciclo de referências',
  'Repeated reference': 'Referência repetida',
  'High fan-out': 'Muitas saídas',
  'References with no target found': 'Referências sem destino encontrado',
  'Observation level': 'Nível das observações',
  'Opens the Expected section': 'Abre a seção Esperadas',
  '{count} expected | {count} expected': '{count} esperada | {count} esperadas',
  'Marks whose observation is not in the last scan: opens the section, where they can be removed':
    'Marcações cuja observação não está na última leitura: abre a seção, onde podem ser removidas',
  '{count} without a matching observation': '{count} sem observação correspondente',
  'Pattern type': 'Tipo de padrão',
  'Observation type': 'Tipo de observação',
  'About this observation': 'Sobre esta observação',
  'All patterns': 'Todos os padrões',
  'All types': 'Todos os tipos',
  'Audit project': 'Projeto da auditoria',
  'Open {name} in the inspector': 'Abrir {name} no inspetor',
  'Projects in this comparison': 'Projetos nesta comparação',
  'Showing all projects because this comparison is incomplete.':
    'A comparação é parcial e mostra todos os projetos.',
  'Save scan of {name}': 'Salvar leitura de {name}',
  'Save scan for all projects': 'Salvar leitura de todos',
  'Saved in commit {hash}': 'Salvo no commit {hash}',
  'Previous text restored': 'Texto anterior restaurado',
  'All projects': 'Todos os projetos',
  'Only {name}': 'Só {name}',
  'No problems or warnings': 'Sem problemas ou avisos',
  'No observations in {name}.': 'Nenhuma observação em {name}.',
  'No observations in this scan.': 'Nenhuma observação nesta leitura.',
  'No patterns in this selection.': 'Nenhum padrão nesta seleção.',
  'No observations of this type.': 'Nenhuma observação deste tipo.',
  'Project: {path}': 'Projeto: {path}',
  '[audit] Outside open projects': 'Fora dos projetos abertos',
  'No source file': 'Sem arquivo de origem',
  'Marked as expected: {subject}.': 'Marcada como esperada: {subject}.',
  'Open {path} at line {line}': 'Abrir {path} na linha {line}',
  'Open {path}': 'Abrir {path}',
  'Go to line {line} of {name}': 'Ir para a linha {line} de {name}',
  'Open {name}': 'Abrir {name}',
  'Show {count} more files<span> · {left} left</span>':
    'Mostrar mais {count} arquivos<span> · faltam {left}</span>',
  'Following links from {count} starting file leaves some files out. {causes}. | Following links from {count} starting files leaves some files out. {causes}.':
    'Os links de {count} ponto de partida não chegam a todos os arquivos. {causes}. | Os links de {count} pontos de partida não chegam a todos os arquivos. {causes}.',
  '{count} file with no incoming links | {count} files with no incoming links':
    '{count} arquivo sem links de entrada | {count} arquivos sem links de entrada',
  '{count} file referenced only by files without a path | {count} files referenced only by files without a path':
    '{count} arquivo citado só por arquivos sem caminho | {count} arquivos citados só por arquivos sem caminho',
  '{count} exempt by the declared scope | {count} exempt by the declared scope':
    '{count} isento pelo escopo declarado | {count} isentos pelo escopo declarado',
  'No entry point: reachability was not computed.':
    'Sem ponto de entrada: a alcançabilidade não foi calculada.',
  'Declared scope by --scope': 'Escopo declarado por --scope',
  'Declared scope in {count} manifests': 'Escopo declarado em {count} manifestos',
  'Declared scope in agent-architecture.json': 'Escopo declarado em agent-architecture.json',
  '{count} pattern | {count} patterns': '{count} padrão | {count} padrões',
  'absorbs {references} and {files}': 'absorve {references} e {files}',
  '{count} reference | {count} references': '{count} referência | {count} referências',
  '{count} file | {count} files': '{count} arquivo | {count} arquivos',
  '{count} file already committed | {count} files already committed':
    '{count} arquivo já no commit | {count} arquivos já no commit',
  '{count} obs.': '{count} obs.',
  '{count} file declared as a starting point (entry or implicit load) | {count} files declared as starting points (entries or implicit loads)':
    '{count} arquivo declarado como ponto de partida (entrada ou carga implícita) | {count} arquivos declarados como pontos de partida (entradas ou cargas implícitas)',
  '{count} with no effect': '{count} sem efeito',
  '{references} · {files}': '{references} · {files}',
  '{count} reference absorbed | {count} references absorbed':
    '{count} referência absorvida | {count} referências absorvidas',
  '{count} file as a starting point | {count} files as starting points':
    '{count} arquivo como ponto de partida | {count} arquivos como pontos de partida',
  'no effect': 'sem efeito',
  'Expected ({count})': 'Esperadas ({count})',
  'Source file: {path}': 'Arquivo de origem: {path}',
  'expected': 'esperada',
  'Unmarked: {subject}.': 'Desmarcada: {subject}.',
  'Hide detail: {subject}': 'Ocultar detalhe: {subject}',
  'Hide': 'Ocultar',
  'View detail': 'Ver detalhe',
  'Marks without an observation ({count})': 'Marcações sem observação ({count})',
  'Remove mark': 'Remover marcação',
  'Mark removed: {subject}.': 'Marcação removida: {subject}.',
  '{title} ({target})': '{title} ({target})',
  '{what} in {where}': '{what} em {where}',
  '{count} marked as expected stays below. | {count} marked as expected stay below.':
    '{count} marcada como esperada fica abaixo. | {count} marcadas como esperadas ficam abaixo.',
  '{subject}, {note}': '{subject}, {note}',

  // Changes
  '{count} relation | {count} relations': '{count} relação | {count} relações',
  '{count} observation | {count} observations': '{count} observação | {count} observações',
  '{count} file not compared, with {others} | {count} files not compared, with {others}':
    '{count} arquivo não comparado, com {others} | {count} arquivos não comparados, com {others}',
  '{count} file not compared | {count} files not compared':
    '{count} arquivo não comparado | {count} arquivos não comparados',
  '{others} not compared | {others} not compared':
    '{others} não comparada | {others} não comparadas',
  '{what}: was left out of the inventory or the observation cap of one of the scans. | {what}: were left out of the inventory or the observation cap of one of the scans.':
    '{what}: ficou fora do inventário ou do teto de observações de uma das leituras. | {what}: ficaram fora do inventário ou do teto de observações de uma das leituras.',
  '{what}: was left out of the inventory of one of the scans. | {what}: were left out of the inventory of one of the scans.':
    '{what}: ficou fora do inventário de uma das leituras. | {what}: ficaram fora do inventário de uma das leituras.',
  '{others} not compared: its file was analyzed in only one of the scans. | {others} not compared: their files were analyzed in only one of the scans.':
    '{others} não comparada: o arquivo dela foi analisado em só uma das leituras. | {others} não comparadas: os arquivos delas foram analisados em só uma das leituras.',
  'Relations and observations of {projects} not compared: reopen the same projects in the order of the saved scan.':
    'Relações e observações de {projects} não comparadas: abra os mesmos projetos na ordem da leitura salva.',
  'Relations and observations not compared: reopen the same projects in the order of the saved scan.':
    'Relações e observações não comparadas: abra os mesmos projetos na ordem da leitura salva.',
  'Relations and observations of {projects} not compared: the saved scan does not record which projects were open.':
    'Relações e observações de {projects} não comparadas: a leitura salva não registra quais projetos estavam abertos.',
  'Relations and observations not compared: the saved scan does not record which projects were open.':
    'Relações e observações não comparadas: a leitura salva não registra quais projetos estavam abertos.',
  '{count} relation added | {count} relations added':
    '{count} relação adicionada | {count} relações adicionadas',
  '{count} relation removed | {count} relations removed':
    '{count} relação removida | {count} relações removidas',
  '{count} file changed | {count} files changed':
    '{count} arquivo alterado | {count} arquivos alterados',
  '{count} file added | {count} files added':
    '{count} arquivo adicionado | {count} arquivos adicionados',
  '{count} file removed | {count} files removed':
    '{count} arquivo removido | {count} arquivos removidos',
  '{count} new observation | {count} new observations':
    '{count} observação nova | {count} observações novas',
  '{count} resolved observation | {count} resolved observations':
    '{count} observação resolvida | {count} observações resolvidas',
  'restored from disk': 'restaurada do disco',
  'manual': 'manual',
  'automatic': 'automática',
  '{origin}, not written': '{origin}, não gravada',
  '--scope option': 'opção --scope',
  'none': 'nenhuma',
  'The declared scope changed between scans (source in the saved scan: {before}; in the current scan: {after}): some of the new or resolved observations may come from the scope declaration, not from changes in the documents.':
    'O escopo declarado mudou entre as leituras (fonte na leitura salva: {before}; na leitura atual: {after}): parte das observações novas ou resolvidas pode vir da declaração de escopo, não de alterações nos documentos.',
  'Showing {shown} of {total}.': 'Mostrando {shown} de {total}.',
  'No open project.': 'Nenhum projeto aberto.',
  'restored and current scans': 'leituras restauradas e da sessão atual',
  'automatic and manual scans': 'leituras automáticas e manuais',
  'content changed · {before} → {after} bytes': 'conteúdo alterado · {before} → {after} bytes',
  'size · {before} → {after} bytes': 'tamanho · {before} → {after} bytes',
  'Documented loading order': 'Ordem de carregamento documentada',
  'Observed loading order': 'Ordem de carregamento observada',
  'Show what Undo changed': 'Mostrar o que foi desfeito',
  '{bytes} bytes': '{bytes} bytes',
  '[file] added': 'adicionado',
  '[file] removed': 'removido',
  'changed': 'alterado',
  '{detail} in the saved scan': '{detail} na leitura salva',
  '[relation] added': 'adicionada',
  '[relation] removed': 'removida',
  'was at line {line} in the saved scan': 'estava na linha {line} da leitura salva',
  '· written target <code>{raw}</code>': '· destino escrito <code>{raw}</code>',
  'no file': 'sem arquivo',
  'new': 'nova',
  'resolved': 'resolvida',
  'was at {where} in the saved scan': 'estava em {where} na leitura salva',
  'new since the saved scan, marked as expected on {date}: {reason}':
    'nova desde a leitura salva, marcada como esperada em {date}: {reason}',
  'new since the saved scan, marked as expected on {date}':
    'nova desde a leitura salva, marcada como esperada em {date}',
  '<strong>Saved scan:</strong> {time}': '<strong>Leitura salva:</strong> {time}',
  '<strong>Saved scan:</strong> {time} (the oldest)':
    '<strong>Leitura salva:</strong> {time} (a mais antiga)',
  'Not written to the app state: valid only until the server restarts.':
    'Não gravada no estado do aplicativo: vale só até reiniciar o servidor.',
  'not written': 'não gravada',
  '<strong>Current scan:</strong> {time}': '<strong>Leitura atual:</strong> {time}',
  'Try saving the current scan again': 'Tentar salvar de novo a leitura atual',
  'The current scan is already saved': 'A leitura atual já está salva',
  'Save current scan': 'Salvar a leitura atual',
  '{name}: saved scan from {time} ({origin})': '{name}: leitura salva de {time} ({origin})',
  '{name}: saved scan from {time}': '{name}: leitura salva de {time}',
  '{name}: {message}': '{name}: {message}',
  'Partial scan in {projects}: “resolved” may mean not read.':
    'Leitura parcial em {projects}: “resolvida” pode querer dizer não lida.',
  'Partial scan: “resolved” may mean not read.':
    'Leitura parcial: “resolvida” pode querer dizer não lida.',
  'No changes.': 'Nenhuma alteração.',
  'Files': 'Arquivos',
  '{count} changed | {count} changed': '{count} alterado | {count} alterados',
  '[file] {count} added | {count} added': '{count} adicionado | {count} adicionados',
  '[file] {count} removed | {count} removed': '{count} removido | {count} removidos',
  'no changes': 'nenhuma alteração',
  '{count} file without a comparable hash or size. | {count} files without a comparable hash or size.':
    '{count} arquivo sem hash nem tamanho comparável. | {count} arquivos sem hash nem tamanho comparáveis.',
  'Relations': 'Relações',
  '[relation] {count} added | {count} added': '{count} adicionada | {count} adicionadas',
  '[relation] {count} removed | {count} removed': '{count} removida | {count} removidas',
  'Observations': 'Observações',
  '{count} new | {count} new': '{count} nova | {count} novas',
  '{count} resolved | {count} resolved': '{count} resolvida | {count} resolvidas',

  // Dialogs
  'Close dialog': 'Fechar diálogo',
  'Add folder': 'Adicionar pasta',
  'Folder path': 'Caminho da pasta',
  'Go': 'Navegar',
  'Up': 'Subir',
  'No subfolders.': 'Nenhuma subpasta.',
  '[button] Scanning…': 'Lendo…',
  'Open this folder': 'Abrir esta pasta',
  'Forget project {name}…': 'Remover o projeto {name} do aplicativo…',
  'Forget…': 'Remover do aplicativo…',
  'Forget {name}?': 'Remover {name} do aplicativo?',
  'Its saved scan, its marks of “expected” and its editing permission are erased. The folder and the files on disk are not touched.':
    'A leitura salva, as marcações de “esperada” e a permissão de edição deste projeto são apagadas. A pasta e os arquivos no disco não são tocados.',
  'Also erase the {count} note of this project | Also erase the {count} notes of this project':
    'Apagar também a {count} anotação deste projeto | Apagar também as {count} anotações deste projeto',
  'The {count} note is erased now. It cannot be recovered. | The {count} notes are erased now. They cannot be recovered.':
    'A {count} anotação é apagada agora. Não há como recuperar. | As {count} anotações são apagadas agora. Não há como recuperar.',
  '{count} note draft of this project was not saved and is discarded. | {count} note drafts of this project were not saved and are discarded.':
    '{count} rascunho de anotação deste projeto não foi salvo e é descartado. | {count} rascunhos de anotação deste projeto não foram salvos e são descartados.',
  '{count} document of this project has unsaved edits. It stays in the list of unsaved documents, only to copy: with the project out of the app, it cannot be saved to the file. | {count} documents of this project have unsaved edits. They stay in the list of unsaved documents, only to copy: with the project out of the app, they cannot be saved to the files.':
    '{count} documento deste projeto tem edição não salva. Ele continua na lista de documentos não salvos, só para copiar: com o projeto fora do aplicativo, não pode ser salvo no arquivo. | {count} documentos deste projeto têm edição não salva. Eles continuam na lista de documentos não salvos, só para copiar: com o projeto fora do aplicativo, não podem ser salvos nos arquivos.',
  'Forget project': 'Remover projeto',
  'Open project': 'Abrir projeto',
  'Search saved projects': 'Buscar projetos salvos',
  'Name or folder path…': 'Nome ou caminho da pasta…',
  'Saved projects': 'Projetos salvos',
  'Opened': 'Aberto',
  'Closed': 'Fechado',
  'Unavailable': 'Indisponível',
  'Checking projects…': 'Consultando projetos…',
  'No project matches the search.': 'Nenhum projeto corresponde à busca.',
  'No saved projects.': 'Nenhum projeto salvo.',
  'Switch closes the other projects.': 'Trocar fecha os outros projetos.',
  'Switch': 'Trocar',
  'Working…': 'Processando…',
  'Open': 'Abrir',
  'Agent': 'Agente',
  'Tool': 'Ferramenta',
  'Policy': 'Política',
  'Workflow': 'Fluxo',
  'Document': 'Documento',
  'my-architecture': 'minha-arquitetura',
  'assistant': 'assistente',
  'context': 'contexto',
  'rules': 'regras',
  'The proposal changed while reading. Review the files again.':
    'A proposta mudou durante a leitura. Revise os arquivos novamente.',
  'Review new architecture': 'Revisar nova arquitetura',
  'New architecture': 'Nova arquitetura',
  'Parent folder': 'Pasta pai',
  'New folder name': 'Nome da nova pasta',
  '[form] Files': 'Arquivos',
  'file-{number}': 'arquivo-{number}',
  'Add file': 'Adicionar arquivo',
  'File {number} name': 'Nome do arquivo {number}',
  'File {number} type': 'Tipo do arquivo {number}',
  'File {number} description': 'Descrição do arquivo {number}',
  'When to open': 'Quando abrir',
  'what this agent does and hands back; open it when you take this role.':
    'o que este agente faz e o que entrega; abra ao assumir este papel.',
  'decisions in force; read before changing what was already decided.':
    'decisões em vigor; leia antes de mudar o que já foi decidido.',
  'rules the work must follow; read before you finish a task.':
    'regras que o trabalho deve seguir; leia antes de concluir uma tarefa.',
  'Remove file {number}': 'Remover arquivo {number}',
  '[form] Relations': 'Relações',
  'Connect files': 'Conectar arquivos',
  'Relation {number} source': 'Origem da relação {number}',
  'Relation {number} type': 'Tipo da relação {number}',
  'Relation {number} target': 'Destino da relação {number}',
  'Remove relation {number}': 'Remover relação {number}',
  'references →': 'referencia →',
  'reads →': 'lê →',
  'uses →': 'usa →',
  'governs →': 'orienta →',
  'Back': 'Voltar',
  'Create and open': 'Criar e abrir',
  'Review files': 'Revisar arquivos',
  // Map filters
  'Map filters': 'Filtros do mapa',
  'Map filters · {count}': 'Filtros do mapa · {count}',
  'Saved filters': 'Filtros salvos',
  'New filter': 'Novo filtro',
  '{count} files · paths': '{count} arquivos · caminhos',
  '{count} files · relations': '{count} arquivos · relações',
  'Highlight': 'Destacar',
  'Open view': 'Abrir vista',
  'Edit filter {name}': 'Editar filtro {name}',
  'Delete filter {name}': 'Excluir filtro {name}',
  'Filter name': 'Nome do filtro',
  'E.g. CLAUDE relations': 'Ex.: Relações do CLAUDE',
  'Show': 'Mostrar',
  'Filter type': 'Tipo de filtro',
  'File relations': 'Relações dos arquivos',
  'Paths between files': 'Caminhos entre os arquivos',
  'Direction': 'Direção',
  'Filter direction': 'Direção do filtro',
  'Both directions': 'Ambos os sentidos',
  'Incoming and outgoing': 'Entradas e saídas',
  'Follow arrows': 'Seguir setas',
  'Outgoing only': 'Somente saídas',
  'Incoming only': 'Somente entradas',
  'Filter files': 'Arquivos do filtro',
  'Remove {path} from the filter': 'Remover {path} do filtro',
  'Add files': 'Adicionar arquivos',
  'Search file for filter': 'Buscar arquivo para filtro',
  'Name or path, e.g. CLAUDE.md': 'Nome ou caminho, ex.: CLAUDE.md',
  'Filter search results': 'Resultados para filtro',
  'No other file matches the search.': 'Nenhum outro arquivo corresponde à busca.',
  '{count} results. Narrow the search to see other paths.':
    '{count} resultados. Refine a busca para ver outros caminhos.',
  '{count} target not found | {count} targets not found':
    '{count} citado não encontrado | {count} citados não encontrados',
  'First {limit} of {count}. Narrow the search.': 'Primeiros {limit} de {count}. Refine a busca.',
  'Select at least two files.': 'Selecione ao menos dois arquivos.',
  '{count} file selected | {count} files selected':
    '{count} arquivo selecionado | {count} arquivos selecionados',
  'Save and highlight': 'Salvar e destacar',
  'Save and open view': 'Salvar e abrir vista',
  '{count} element | {count} elements': '{count} elemento | {count} elementos',
  'partial result': 'resultado parcial',
  'No relation found.': 'Nenhuma relação encontrada.',
  'Partial result: limit of {limit} elements, 600 relation pairs or search budget reached. {omitted} relations/paths omitted. Refine the filter; the paths shown stay complete.':
    'Resultado parcial: limite de {limit} elementos, 600 pares de relação ou orçamento de busca atingido. {omitted} relações/caminhos omitidos. Refine o filtro; caminhos exibidos permanecem completos.',
  '{count} relation followed in reverse. | {count} relations followed in reverse.':
    '{count} relação percorrida no sentido inverso. | {count} relações percorridas no sentido inverso.',
  'File outside the open folders: <code>{path}</code>':
    'Arquivo fora dos projetos abertos: <code>{path}</code>',
  'No path: <code>{from}</code> {arrow} <code>{to}</code>':
    'Sem caminho: <code>{from}</code> {arrow} <code>{to}</code>',
  '{count} more pairs without a path. Refine the filter.':
    'Mais {count} pares sem caminho. Refine o filtro.',
  'Filter view {name}': 'Vista do filtro {name}',
  'Close view {name}': 'Fechar vista {name}',
  'Close highlight {name}': 'Fechar destaque {name}',
  'Skills': 'Skills',
  'Agents': 'Agentes',
  'Manifests': 'Manifestos',
  'Other': 'Outros',
  // Explorer
  'Collapse folder {name}': 'Recolher pasta {name}',
  'Expand folder {name}': 'Expandir pasta {name}',
  'Folder with its own instructions: {names}': 'Pasta com instruções próprias: {names}',
  'own instructions': 'instruções próprias',
  '{name} is now project {position} of {count}.':
    '{name} agora é o {position}º de {count} projetos.',
  'Could not change the project order: {message} The previous order was kept.':
    'Não foi possível mudar a ordem dos projetos: {message} A ordem anterior foi mantida.',
  'Search files': 'Buscar arquivos',
  'Name, path or title…': 'Nome, caminho ou título…',
  'Clear search': 'Limpar busca',
  'Skills and objects': 'Skills e objetos',
  'Skills and agents': 'Skills e agentes',
  'Filter files by class': 'Filtrar arquivos por classe',
  'File class': 'Classe dos arquivos',
  '[files] All': 'Todos',
  'With observations': 'Com observações',
  'first {limit}': 'primeiros {limit}',
  'No file matches the search.': 'Nenhum arquivo corresponde à busca.',
  'No logical objects.': 'Nenhum objeto lógico.',
  'Open a folder to explore its files.': 'Abra uma pasta para explorar seus arquivos.',
  'Open projects': 'Projetos abertos',
  'Dismiss project order error': 'Dispensar erro da ordem dos projetos',
  'Project {name}': 'Projeto {name}',
  'Reorder {name} ({position} of {count}): drag, or use the up and down arrows':
    'Reordenar {name} ({position}º de {count}): arraste ou use as setas para cima e para baixo',
  'Drag to reorder (or ↑ and ↓)': 'Arraste para mudar a ordem (ou ↑ e ↓)',
  'Expand project {name}': 'Expandir projeto {name}',
  'Collapse project {name}': 'Recolher projeto {name}',
  'Go to project {name}': 'Ir para o projeto {name}',
  'Actions for project {name}': 'Ações do projeto {name}',
  'Order': 'Ordem',
  'Move {name} up': 'Mover {name} para cima',
  'Move {name} down': 'Mover {name} para baixo',
  'Move up': 'Mover para cima',
  'Move down': 'Mover para baixo',
  'Close': 'Fechar',
  'Close {name}': 'Fechar {name}',
  // Home
  'Home': 'Início',
  'Projects': 'Projetos',
  'Folder': 'Pasta',
  'Saved and closed': 'Salvos e fechados',
  'relation limit reached': 'limite de relações atingido',
  'Relation limit reached. Open the Audit with all projects':
    'Limite de relações atingido. Abrir a Auditoria com todos os projetos',
  'Show project {name}': 'Mostrar o projeto {name}',
  'Open project {name}': 'Abrir projeto {name}',
  'The folder no longer exists or cannot be read': 'A pasta não existe mais ou não pode ser lida',
  'unavailable': 'indisponível',
  '{count} instruction file | {count} instruction files':
    '{count} arquivo de instruções | {count} arquivos de instruções',
  'No instruction files': 'Nenhum arquivo de instruções',
  'The file name identifies instructions such as AGENTS.md. Context also shows rules that agents load automatically.':
    'O nome do arquivo identifica instruções como AGENTS.md. O Contexto também mostra regras que os agentes carregam automaticamente.',
  'See Context for rules in .claude/rules/. They are separate from the instruction count.':
    'As regras em .claude/rules/ aparecem no Contexto e ficam fora desta contagem.',
  '↳ {parent} · +{count} level | ↳ {parent} · +{count} levels':
    '↳ {parent} · +{count} nível | ↳ {parent} · +{count} níveis',
  'No files from this filter in this project.': 'Nenhum arquivo deste filtro neste projeto.',
  'Drop to place {name} at position {position} of {count} · Esc cancels':
    'Solte para colocar {name} na posição {position} de {count} · Esc cancela',
  'Drag {name} above or below another project · Esc cancels':
    'Arraste {name} acima ou abaixo de outro projeto · Esc cancela',
  // Structure
  'not followed': 'não seguido',
  'partly read': 'lido em parte',
  'Text partly read: the limits are in the Audit.':
    'Texto lido em parte: os limites estão na Auditoria.',
  'not read': 'não lido',
  'read failure': 'falha de leitura',
  'Read failure: {reason} (see the Audit).': 'Falha de leitura: {reason} (consulte a Auditoria).',
  'Not read: {reason} (see the Audit).': 'Não lido: {reason} (consulte a Auditoria).',
  'other type': 'outro tipo',
  'Other type ({extension}): references are looked for only in {extensions}.':
    'Outro tipo ({extension}): as referências são procuradas só em {extensions}.',
  'no extension': 'sem extensão',
  'The number is a minimum: the count beyond the limit also stopped.':
    'O número é um mínimo: a contagem fora do limite também parou.',
  'The number is a minimum: what is inside a folder with an unreadable name is not counted.':
    'O número é um mínimo: o que há dentro de uma pasta de nome ilegível não é contado.',
  'see the folder observation': 'veja a observação da pasta',
  'There may be observations missing here, and references into it are checked for existence only.':
    'Pode faltar observação aqui, e referências para dentro dela são conferidas só por existência.',
  'The item limit stopped before this folder: nothing in it was listed or read. {limitWords}':
    'O limite de itens parou antes desta pasta: nada dela foi listado nem lido. {limitWords}',
  'Nothing in this folder entered the scan: there is a name that is not valid UTF-8 ({see}), and the item limit left the rest out. {limitWords}':
    'Nada desta pasta entrou na leitura: há nome que não é UTF-8 válido ({see}), e o limite de itens deixou o resto fora. {limitWords}',
  'Nothing in this folder entered the scan: the reader could not read the folder or the names in it ({see}). There may be observations missing here.':
    'Nada desta pasta entrou na leitura: o leitor não conseguiu ler a pasta ou os nomes nela ({see}). Pode faltar observação aqui.',
  '[folder] not read': 'não lida',
  'not read · at least {count} item on disk | not read · at least {count} items on disk':
    'não lida · pelo menos {count} item no disco | não lida · pelo menos {count} itens no disco',
  'not read · {count} item on disk | not read · {count} items on disk':
    'não lida · {count} item no disco | não lida · {count} itens no disco',
  'The item limit stopped in the middle of this folder: part of the items was neither listed nor read. {limitWords}':
    'O limite de itens parou no meio desta pasta: parte dos itens não foi listada nem lida. {limitWords}',
  'Part of the items in this folder was left out of the scan: the item limit stopped in the middle of it, and there is a name that is not valid UTF-8 ({see}). {limitWords}':
    'Parte dos itens desta pasta ficou fora da leitura: o limite de itens parou no meio dela, e há nome que não é UTF-8 válido ({see}). {limitWords}',
  'There is a name in this folder that is not valid UTF-8: that item was left out of the scan ({see}). There may be observations missing here.':
    'Há nome nesta pasta que não é UTF-8 válido: esse item ficou fora da leitura ({see}). Pode faltar observação aqui.',
  'partly read · at least {count} item left out | partly read · at least {count} items left out':
    'lida em parte · pelo menos {count} item fora | lida em parte · pelo menos {count} itens fora',
  'partly read · {count} item left out | partly read · {count} items left out':
    'lida em parte · {count} item fora | lida em parte · {count} itens fora',
  'Hide contents of {name}': 'Ocultar conteúdo de {name}',
  'Show contents of {name}': 'Mostrar conteúdo de {name}',
  'Hide contents': 'Ocultar conteúdo',
  'Show contents here': 'Mostrar conteúdo aqui',
  '{count} item | {count} items': '{count} item | {count} itens',
  'empty': 'vazia',
  'points to {count} file | points to {count} files':
    'aponta para {count} arquivo | aponta para {count} arquivos',
  'points to: {state}': 'aponta para: {state}',
  'referenced by {count} file | referenced by {count} files':
    'citado por {count} arquivo | citado por {count} arquivos',
  'Structure of {name}': 'Estrutura de {name}',
  '{unsaved} in {place}': '{unsaved} em {place}',
  '{count} project | {count} projects': '{count} projeto | {count} projetos',
  '{count} folder | {count} folders': '{count} pasta | {count} pastas',
  'Class': 'Classe',
  'Points to': 'Aponta para',
  'Referenced by': 'Citado por',
  'Distinct files the item points to, not counting the file itself':
    'Arquivos para os quais o item aponta, em arquivos distintos, sem contar o próprio arquivo',
  'Distinct files that reference the item, not counting the file itself':
    'Arquivos que citam o item, em arquivos distintos, sem contar o próprio arquivo',
  'Problems and warnings of the Audit about the item; on a folder, about the files inside it':
    'Problemas e avisos da Auditoria sobre o item; numa pasta, sobre os arquivos dentro dela',
  'Folder above: {name}': 'Pasta acima: {name}',
  '{files} (of {total})': '{files} (de {total})',
  'No item of this class filter in this folder.': 'Nenhum item deste filtro de classe nesta pasta.',
  'Folder {label}. {details}': 'Pasta {label}. {details}',
  'Empty folder.': 'Pasta vazia.',

  // Maps
  '+{count} in the inspector': '+{count} no inspetor',
  '+{count} not on the map: items of this folder in the inspector':
    '+{count} fora do mapa: itens desta pasta no inspetor',
  '+{count} not on the map: relations of the file in the inspector':
    '+{count} fora do mapa: relações do arquivo no inspetor',
  'Map legend': 'Legenda do mapa',
  'Reference direction': 'Direção da referência',
  'Thicker arrow: more references': 'Seta mais grossa: mais referências',
  'Map controls': 'Controles do mapa',
  'Items on the map': 'Itens no mapa',
  '[items] All': 'Todos',
  '[items] Linked': 'Com vínculo',
  'Zoom out of the map': 'Afastar mapa',
  'Zoom in on the map': 'Aproximar mapa',
  'Zoom out of the map · {percent}': 'Afastar mapa · {percent}',
  'Zoom in on the map · {percent}': 'Aproximar mapa · {percent}',
  'Fit the map': 'Enquadrar mapa',
  'Focus selection': 'Focar seleção',
  'Focus on this file’s links. Choose “Folder map” to go back.':
    'Focar no mapa para ver os links deste arquivo. Volte por “Mapa da pasta”.',
  'Selected file · {path}': 'Arquivo selecionado · {path}',
  'AGENTS.md found in this project': 'AGENTS.md encontrado neste projeto',
  'Files for {agent} found in this project': 'Arquivos de {agent} encontrados neste projeto',
  'Claude Code memory · {project}': 'Memória do Claude Code · {project}',
  'Path on disk': 'Caminho no disco',
  'The file you edited is not included.':
    'O arquivo do link foi editado e ainda está fora deste commit.',
  'Include {file}': 'Incluir {file}',
  'Some arrows only appear with the pointer or the focus on a card':
    'Algumas setas só aparecem com o ponteiro ou o foco num cartão',
  'Some numbers only appear with the pointer or the focus on a card':
    'Alguns números só aparecem com o ponteiro ou o foco num cartão',
  'Open inspector': 'Abrir inspetor',
  'Text, relations and evidence of this file in the inspector (Enter on the card)':
    'Texto, relações e evidências deste arquivo no inspetor (Enter no cartão)',

  'Map: the references between the items of this folder, summed':
    'Mapa: as referências entre os itens desta pasta, somadas',
  '{count} inside | {count} inside': '{count} dentro | {count} dentro',
  '{count} to itself | {count} to itself': '{count} para si mesmo | {count} para si mesmo',
  '{count} written reference from files of {source} to files of {target} | {count} written references from files of {source} to files of {target}':
    '{count} referência escrita de arquivos de {source} para arquivos de {target} | {count} referências escritas de arquivos de {source} para arquivos de {target}',
  '{count} written reference from files of {source} to {target} | {count} written references from files of {source} to {target}':
    '{count} referência escrita de arquivos de {source} para {target} | {count} referências escritas de arquivos de {source} para {target}',
  '{count} written reference from {source} to files of {target} | {count} written references from {source} to files of {target}':
    '{count} referência escrita de {source} para arquivos de {target} | {count} referências escritas de {source} para arquivos de {target}',
  '{count} written reference from {source} to {target} | {count} written references from {source} to {target}':
    '{count} referência escrita de {source} para {target} | {count} referências escritas de {source} para {target}',
  'Links from this folder': 'Links desta pasta',
  'This folder (.)': 'Esta pasta (.)',
  'Elsewhere in this project': 'Em outro lugar deste projeto',
  'Another open project: {project}': 'Outro projeto aberto: {project}',
  'Other open projects': 'Outros projetos abertos',
  '[map] Outside open projects': 'Fora dos projetos abertos',
  '+{count} other destination | +{count} other destinations':
    '+{count} outro destino | +{count} outros destinos',
  'from {names}': 'de {names}',
  'from {first}, {second} and {count} more': 'de {first}, {second} e mais {count}',
  'Files and folders': 'Arquivos e pastas',
  'Open {source} at line {line}, linking to {target}':
    'Abrir {source} na linha {line}, que aponta para {target}',
  'Links to this folder': 'Links para esta pasta',
  'To this folder (.)': 'Para esta pasta (.)',
  '+{count} other source | +{count} other sources':
    '+{count} outra origem | +{count} outras origens',
  'to {names}': 'para {names}',
  'to {first}, {second} and {count} more': 'para {first}, {second} e mais {count}',
  'References of the arrow': 'Referências da seta',
  'Close the references of the arrow': 'Fechar as referências da seta',
  '{file} · line {line}': '{file} · linha {line}',
  'line {line}': 'linha {line}',
  'Show {count} more · {left} left': 'Mostrar mais {count} · faltam {left}',
  '+{count} more | +{count} more': 'mais {count} | mais {count}',
  'Arrow without a number: 1 reference': 'Seta sem número: 1 referência',
  '{count} item over the limit of {limit} cards | {count} items over the limit of {limit} cards':
    '{count} item além do limite de {limit} cartões | {count} itens além do limite de {limit} cartões',
  'This folder has no items in this scan.': 'Esta pasta não tem itens nesta leitura.',
  'The file ends with a newline.': 'O arquivo termina com uma quebra de linha.',
  '{count} broken link in the current scan | {count} broken links in the current scan':
    '{count} link sem destino na leitura atual | {count} links sem destino na leitura atual',
  'File deleted · {lines}': 'Arquivo excluído · {lines}',
  'Change · {lines}': 'Alteração · {lines}',
  'Cursor at end of file · {position}': 'Cursor no fim do arquivo · {position}',
  'End of file': 'Fim do arquivo',
  'Document title · {title}': 'Título do documento · {title}',
  'One item in this folder.': 'Um item nesta pasta.',
  'No links between items.': 'Sem links entre os itens.',

  'references {count} file outside the folder | references {count} files outside the folder':
    'aponta para {count} arquivo fora da pasta | aponta para {count} arquivos fora da pasta',
  'referenced by {count} file outside the folder | referenced by {count} files outside the folder':
    'citado por {count} arquivo fora da pasta | citado por {count} arquivos fora da pasta',

  'Ctrl+O opens a saved project · Ctrl+K searches files · Ctrl+B shows or hides the explorer · Alt+←/→ goes back and forward. The dividers accept dragging and arrow keys; double-click restores the size.':
    'Ctrl+O abre um projeto salvo · Ctrl+K busca arquivos · Ctrl+B mostra ou recolhe o explorador · Alt+←/→ volta e avança. As divisórias aceitam arraste e as setas; clique duplo restaura o tamanho.',

  'The <b>Structure</b> lists folders and files with their class, how many files each one points to, how many reference it and the observations. A click on a file opens the inspector.':
    'A <b>Estrutura</b> lista pastas e arquivos com a classe, quantos arquivos cada um cita, quantos o citam e as observações. Um clique num arquivo abre o inspetor.',
  'The <b>Map</b> of a folder sums the references between its items; the number on an arrow opens the list. On a card, ↙ and ↗ are the numbers of the Structure, and “inside” counts the references between its own files. With a file selected, the Map shows its folder with the file marked (a file without a card there, its own map): a click on the file shows its relations, and another opens the inspector.':
    'O <b>Mapa</b> de uma pasta soma as referências entre os itens dela; o número na seta abre a lista. Num cartão, ↙ e ↗ são os números da Estrutura, e “dentro” conta as referências entre os arquivos dele. Com um arquivo selecionado, o Mapa mostra a pasta dele com o arquivo marcado (um arquivo sem cartão nela, o mapa dele): um clique no arquivo mostra as relações dele, e outro abre o inspetor.',
  '<b>Close</b>, in the tree, closes a project; <b>×</b>, on Home or in Open project, forgets it.':
    '<b>Fechar</b>, na árvore, fecha um projeto; <b>×</b>, no Início ou em Abrir projeto, o remove do aplicativo.',
  'Reads the files on disk again': 'Lê de novo os arquivos do disco',

  // Help
  '<b>Edit</b> makes a Markdown or JSON settings file editable, after turning editing on in the project; in JSON, Esc then Tab leaves the text. <b>Save</b> (Ctrl+S) never writes over a file changed on disk; <b>Undo</b> reverts the last save.':
    '<b>Editar</b> torna editável um arquivo Markdown ou JSON de configuração, depois de ligar a edição no projeto; no JSON, Esc e depois Tab saem do texto. <b>Salvar</b> (Ctrl+S) nunca grava por cima de um arquivo mudado no disco; <b>Desfazer</b> volta a última gravação.',

  'Trace between files': 'Caminho entre arquivos',
  'Audit of references': 'Auditoria de referências',
  'Dismiss notice': 'Dispensar aviso',
  '{count} notice | {count} notices': '{count} aviso | {count} avisos',
  // Summary
  'Summary': 'Resumo',
  'Summary · {project}': 'Resumo · {project}',
  'Summary · all projects': 'Resumo · todos os projetos',
  'Summary tabs': 'Abas do resumo',
  'Summary project': 'Projeto do resumo',
  'Scan': 'Leitura',
  'Files listed': 'Arquivos listados',
  'Files listed in {project}': 'Arquivos listados em {project}',
  'Read for references': 'Lidos em busca de referências',
  'Other types': 'Outros tipos',
  '{extension} {count}': '{extension} {count}',
  '[files] Not read': 'Não lidos',
  'Read failures': 'Falhas de leitura',
  'Read in part': 'Lidos em parte',
  'Listing failures': 'Falhas de listagem',
  'Items not listed': 'Itens não listados',
  'at least {count}': 'pelo menos {count}',
  'Symlinks': 'Links simbólicos',
  'Default tab for this project. This is the first convention detected at its root.':
    'Aba padrão deste projeto por ser a primeira convenção detectada na pasta principal.',
  'AGENTS.md conv.': 'Convenção AGENTS.md',
  'AGENTS.md convention': 'Convenção do AGENTS.md',
  '{size} B': '{size} B',
  '{size} KB': '{size} KB',
  '{size} MB': '{size} MB',
  'at least {size}': 'pelo menos {size}',
  'memory': 'memória',
  'rule': 'regra',
  'instructions': 'instruções',
  'Written references': 'Referências escritas',
  '{syntax} {count}': '{syntax} {count}',
  'Targets not found': 'Citados não encontrados',
  '+{count} expected | +{count} expected': '+{count} esperado | +{count} esperados',
  'Relations left out': 'Relações deixadas de fora',
  'In the folder {folder}': 'Na pasta {folder}',
  'In the root folder of {project}': 'Na pasta raiz de {project}',
  'In the root folder of {project}, with the project {projects} | In the root folder of {project}, with the projects {projects}':
    'Na pasta raiz de {project}, com o projeto {projects} | Na pasta raiz de {project}, com os projetos {projects}',
  'In the folder {folder}, with the project {projects} | In the folder {folder}, with the projects {projects}':
    'Na pasta {folder}, com o projeto {projects} | Na pasta {folder}, com os projetos {projects}',
  'Items': 'Itens',
  'Written here': 'Escritas aqui',
  'Between items': 'Entre itens',
  'Inside an item': 'Dentro de um item',
  'Leave the folder': 'Saem da pasta',
  'Arrive from outside': 'Chegam de fora',
  '{place} {count}': '{place} {count}',
  'L{line}': 'L{line}',
  'Conventions: {names}': 'Convenções: {names}',
  'Scanned today at {time}': 'Leitura de hoje, {time}',
  'Scanned on {date} at {time}': 'Leitura de {date}, {time}',
  '{count} symlink | {count} symlinks': '{count} link simbólico | {count} links simbólicos',
  'References': 'Referências',
  '[selection] Back': 'Voltar seleção',
  'Back (Alt+←)': 'Voltar (Alt+←)',
  '[selection] Forward': 'Avançar seleção',
  'Forward (Alt+→)': 'Avançar (Alt+→)',
  'Location': 'Localização',
  '{count} folder in between | {count} folders in between':
    '{count} pasta intermediária | {count} pastas intermediárias',
  'Rescan projects': 'Reler projetos',
  'Dismiss error': 'Dispensar erro',
  '{name} closed': '{name} fechado',
  'Reopen': 'Reabrir',
  'Dismiss the closed-project notice': 'Dispensar aviso de projeto removido',
  'Connecting…': 'Conectando…',
  'Explorer width': 'Largura do explorador',
  'Bottom panel height': 'Altura do painel inferior',
  'Hide bottom panel': 'Recolher painel inferior',
  'Inspector width': 'Largura do inspetor',
  '[close] Hide inspector': 'Fechar inspetor',
  'Tools': 'Ferramentas',
  '{changes} since the saved scan': '{changes} desde a leitura salva',
  'No change since the saved scan': 'Nenhuma alteração desde a leitura salva',
  'Scanning…': 'Lendo arquivos…',

  // Trace
  'Source file A': 'Arquivo de origem A',
  'Target file B': 'Arquivo de destino B',
  'Source: path of the file': 'Origem: caminho do arquivo',
  'Target: path of the file': 'Destino: caminho do arquivo',
  'No file at this path.': 'Nenhum arquivo neste caminho.',
  'With that ending:': 'Com esse final:',
  'Trace direction': 'Direção do caminho',
  '[action] Trace': 'Traçar',
  '{count} step | {count} steps': '{count} passo | {count} passos',
  'Structural relation in both directions': 'Relação estrutural nos dois sentidos',
  'reverse direction': 'sentido inverso',
  'No trace following the arrows.': 'Nenhum caminho seguindo as setas.',
  'No trace found between these files in the open projects.':
    'Nenhum caminho encontrado entre estes arquivos nos projetos abertos.',

  // Inspector
  'Only the lines shown are on the page: the browser search (Ctrl+F) and copying do not reach the others.':
    'Só as linhas mostradas estão na página: a busca do navegador (Ctrl+F) e o copiar não alcançam as demais.',
  'Line {line} does not exist in the version of the file on disk, which ends at line {last}: it changed after the scan.':
    'A linha {line} não existe na versão do arquivo no disco, que termina na linha {last}: ele mudou depois da leitura.',
  'Show {count} earlier · {left} left': 'Mostrar {count} anteriores · faltam {left}',
  '(item limit).': '(limite de itens).',
  '({cause}: see the observation below).': '({cause}: veja a observação abaixo).',
  '({cause} and item limit; see the observation below).':
    '({cause} e limite de itens; veja a observação abaixo).',
  'above the open project': 'acima do projeto aberto',
  'name without a file': 'nome sem arquivo',
  'Where it points': 'Para onde aponta',
  'What points to it': 'Quem aponta para ele',
  'Targets: files or targets not found, distinct. Relations: every reference.':
    'Destinos: arquivos ou citados não encontrados, distintos. Relações: cada referência.',
  'Files: those that reference this file, distinct. Relations: every reference.':
    'Arquivos: os que citam este arquivo, distintos. Relações: cada referência.',
  '{count} target | {count} targets': '{count} destino | {count} destinos',
  'References of this file to itself: they appear in both lists, after the others.':
    'Referências deste arquivo a ele mesmo: aparecem nas duas listas, depois das demais.',
  '{count} self-reference | {count} self-references':
    '{count} autorreferência | {count} autorreferências',
  '{relation}: view the evidence': '{relation}: ver a evidência',
  'Evidence: {relation} at line {line}': 'Evidência: {relation} na linha {line}',
  'Evidence: {relation}': 'Evidência: {relation}',
  '{evidence}, resolved {how}': '{evidence}, resolvida {how}',
  '(resolved {how})': '(resolvida {how})',
  '{evidence}, resolved {how}, in another project: {project}':
    '{evidence}, resolvida {how}, em outro projeto: {project}',
  '(resolved {how}, in another project: {project})':
    '(resolvida {how}, em outro projeto: {project})',
  'self-reference': 'autorreferência',
  'declared scope: {pattern}': 'escopo declarado: {pattern}',
  'Show {count} more target · {left} left | Show {count} more targets · {left} left':
    'Mostrar mais {count} destino · faltam {left} | Mostrar mais {count} destinos · faltam {left}',
  'Show {count} more file · {left} left | Show {count} more files · {left} left':
    'Mostrar mais {count} arquivo · faltam {left} | Mostrar mais {count} arquivos · faltam {left}',
  'Other type ({extension}): references are not looked for in this file.':
    'Outro tipo ({extension}): as referências não são procuradas neste arquivo.',
  'Error: {message}': 'Erro: {message}',
  'Not read · {atLeast}{count} item on disk | Not read · {atLeast}{count} items on disk':
    'Não lida · {atLeast}{count} item no disco | Não lida · {atLeast}{count} itens no disco',
  '[folder] Not read': 'Não lida',
  'the reader could not read the folder or the names in it':
    'o leitor não conseguiu ler a pasta ou os nomes nela',
  'Partly read · {atLeast}{count} item left out | Partly read · {atLeast}{count} items left out':
    'Lida em parte · {atLeast}{count} item fora | Lida em parte · {atLeast}{count} itens fora',
  'name that is not valid UTF-8': 'nome que não é UTF-8 válido',
  '{count} line | {count} lines': '{count} linha | {count} linhas',
  'Identity the file itself declares in the frontmatter; wikilinks [[name]] without a folder resolve by it':
    'Identidade que o próprio arquivo declara no frontmatter; wikilinks [[nome]] sem pasta resolvem por ela',
  'Declared name:': 'Nome declarado:',
  'Copy path': 'Copiar caminho',
  'Copy absolute path: {path}': 'Copiar caminho absoluto: {path}',
  'Could not copy the path.': 'Não foi possível copiar o caminho.',
  'Path copied': 'Caminho copiado',
  'partly read: JSON depth limit': 'lido em parte: limite de profundidade do JSON',
  'not read: text limit of the scan': 'não lido: limite de texto da leitura',
  'preview limited to 1 MiB': 'prévia limitada a 1 MiB',
  'Use this file as source A of the Trace': 'Usar este arquivo como origem A do Caminho',
  'More actions for {name}': 'Mais ações para {name}',
  'Use this file as target B of the Trace': 'Usar este arquivo como destino B do Caminho',
  'File details': 'Detalhes do arquivo',
  'Evidence': 'Evidências',
  'Notes': 'Anotações',
  'Reading file…': 'Lendo arquivo…',
  'Select a file to read its content.': 'Selecione um arquivo para ler seu conteúdo.',
  'Read the evidence in {name}': 'Ler evidência em {name}',
  'Relation declared in the manifest above.': 'Relação declarada no manifesto acima.',
  'Resolved {how}.': 'Resolvida {how}.',
  'Resolved {how}, in another project: {project}.': 'Resolvida {how}, em outro projeto: {project}.',
  '<b>Declared scope:</b> {kindName} (<code>{kindCode}</code>), pattern <code>{pattern}</code>. The target does not exist in the package; the reference was absorbed and is counted in the summary of the audit, with no proof that the file will exist at run time.':
    '<b>Escopo declarado:</b> {kindName} (<code>{kindCode}</code>), padrão <code>{pattern}</code>. O destino não existe no pacote; a referência foi absorvida e é contada no resumo da auditoria, sem prova de que o arquivo existirá durante a execução.',
  'Show {count} more evidence item | Show {count} more evidence items':
    'Mostrar mais {count} evidência | Mostrar mais {count} evidências',
  'No relation found for this file.': 'Nenhuma relação encontrada para este arquivo.',
  'Declared in agent-architecture.json · {type}': 'Declarado no agent-architecture.json · {type}',
  'File note': 'Anotação do arquivo',
  'Save note': 'Salvar anotação',
  '[note] Saving…': 'Salvando…',
  'Unsaved changes': 'Alterações não salvas',
  'Select a file in the tree, the Structure or the map.':
    'Selecione um arquivo na árvore, na Estrutura ou no mapa.',

  'Open a project': 'Abrir um projeto',
  'In the <b>Projects</b> menu, <b>Add folder</b> saves a folder as a project and opens it; <b>Open project</b> lists the saved projects.':
    'No menu <b>Projetos</b>, <b>Adicionar pasta</b> salva uma pasta como projeto e a abre; <b>Abrir projeto</b> lista os projetos salvos.',
  'The app does not rescan by itself: after editing files elsewhere, use <b>Rescan</b>.':
    'O app não relê sozinho: depois de mudar arquivos fora dele, use <b>Reler</b>.',
  'Structure and Map': 'Estrutura e Mapa',
  'Inspector': 'Inspetor',
  'Read the file and its observations. Use “…” to copy its path or choose <b>Trace from here</b> or <b>Trace to here</b>. The tabs below the text are File, Relations, Evidence and Notes. Outside Context, Relations also lists the conventions that name this file.':
    'Leia o arquivo e suas observações. Em “…” você pode copiar o caminho ou escolher <b>Traçar a partir daqui</b> ou <b>Traçar até aqui</b>. As abas abaixo do texto são Arquivo, Relações, Evidências e Anotações. Fora da vista Contexto, Relações também lista as convenções que mencionam o arquivo.',
  'Audit': 'Auditoria',
  'Lists the observations by level: Problems, Warnings, Info and All. Patterns (cycles, repeated references, high fan-out) are kept apart, out of the count.':
    'Lista as observações por nível: Problemas, Avisos, Informativos e Todas. Padrões (ciclos, referências repetidas, muitas saídas) ficam à parte, fora da contagem.',
  'Without a path: no reference leads to the file from the entry points; orphan: no file references it.':
    'Sem caminho: nenhuma referência leva ao arquivo a partir dos pontos de entrada; órfão: nenhum arquivo o cita.',
  'The line number opens the file at that line; the rest of the row opens the detail, with <b>Mark as expected</b> (out of the counts, in this app only) and <b>Declare in project…</b> (the excerpt for agent-architecture.json).':
    'O número da linha abre o arquivo nessa linha; o resto da linha abre o detalhe, com <b>Marcar como esperada</b> (fora das contagens, só neste app) e <b>Declarar no projeto…</b> (o trecho para o agent-architecture.json).',
  'Looks for the shortest path from A to B through the written references; “Both directions” also follows arrows backwards.':
    'Procura o menor caminho de A até B pelas referências escritas; “Ambos os sentidos” também percorre setas ao contrário.',
  'Compares the current scan with the saved scan of each project: new or resolved files, relations and observations. The first scan is saved, and <b>Save current scan</b> replaces it; it stays valid after the server restarts and is erased when the project is forgotten.':
    'Compara a leitura atual com a leitura salva de cada projeto: arquivos, relações e observações novas ou resolvidas. A primeira leitura fica salva, e <b>Salvar a leitura atual</b> a substitui; ela continua valendo depois de reiniciar o servidor e é apagada ao remover o projeto.',
  'Filters': 'Filtros',
  'Above the tree, the class and With observations filter the tree and the Structure, without changing the map. Manifests: agent-architecture.json, .mcp.json, plugin.json and manifest.json. The <b>Skills</b> tab lists the skills, the sub-agents and the objects declared in agent-architecture.json.':
    'Acima da árvore, a classe e Com observações filtram a árvore e a Estrutura, sem mudar o mapa. Manifestos: agent-architecture.json, .mcp.json, plugin.json e manifest.json. A aba <b>Skills</b> lista as skills, os subagentes e os objetos declarados no agent-architecture.json.',
  '<b>Filters</b>, in the bottom bar, chooses files by their path and shows their relations or the paths between them, highlighted on the map or in their own view.':
    '<b>Filtros</b>, na barra de baixo, escolhe arquivos pelo caminho e mostra as relações deles ou os caminhos entre eles, em destaque no mapa ou numa vista própria.',
  'Create an architecture': 'Criar uma arquitetura',
  '<b>New architecture</b> creates a new folder with files, types and relations, after you review each file; it never overwrites a folder.':
    '<b>Nova arquitetura</b> cria uma pasta nova com arquivos, tipos e relações, depois de você revisar cada arquivo; nunca sobrescreve uma pasta.',
  'Shortcuts': 'Atalhos',
  'Scan limits': 'Limites da leitura',
  '{items} items divided among the open projects, {file} MiB per file, {text} MiB of text per scan. Symbolic links are not followed.':
    '{items} itens repartidos pelos projetos, {file} MiB por arquivo, {text} MiB de texto por leitura. Links simbólicos não são seguidos.',
  'Ignored folders: {folders}.': 'Pastas ignoradas: {folders}.',
  'Excluded folders in {project}: {folders}.': 'Pastas excluídas em {project}: {folders}.',
  'Excluded folder': 'Pasta excluída',

  // Scope
  'View mode of {name}': 'Modo da vista {name}',
  'Structure: folders and files as they are on disk':
    'Estrutura: pastas e arquivos como estão no disco',
  'Structure': 'Estrutura',
  'Map of {name}': 'Mapa de {name}',
  'Map: references of the selected file': 'Mapa: referências do arquivo selecionado',
  'Map': 'Mapa',
  'Folder panel: {path}': 'Painel da pasta {path}',
  'View the evidence of the reference {id}': 'Ver evidência da referência {id}',

  'Trace': 'Caminho',
  'Clear trace': 'Limpar caminho',

  'Reference to the current folder': 'Referência à pasta atual',
  'Reference to the open project': 'Referência ao projeto aberto',
  '{name} (project)': '{name} (projeto)',
  'Missing target': 'Destino ausente',
  'From {name}': 'De {name}',
  'Broken links': 'Links quebrados',
  'Missing targets from {name}': 'Destinos ausentes de {name}',
  '{count} missing | {count} missing': '{count} ausente | {count} ausentes',
  '{count} missing target | {count} missing targets':
    '{count} destino ausente | {count} destinos ausentes',
  'Not read': 'Não lido',
  'Referenced folder': 'Pasta citada',
  'Files that reference it': 'Arquivos que o citam',
  'Files it references': 'Arquivos que ele cita',
  '“inside” on a card: references between its own files':
    '“dentro” num cartão: referências entre os arquivos dele',
  'Manifest: {files}': 'Manifesto: {files}',
  '{step} · reverse': '{step} · inverso',
  'Step {steps}. {count} relation from {source} to {target}. View the evidence | Step {steps}. {count} relations from {source} to {target}. View the evidence':
    'Passo {steps}. {count} relação de {source} para {target}. Ver evidências | Passo {steps}. {count} relações de {source} para {target}. Ver evidências',
  '{count} relation from {source} to {target}. View the evidence | {count} relations from {source} to {target}. View the evidence':
    '{count} relação de {source} para {target}. Ver evidências | {count} relações de {source} para {target}. Ver evidências',
  'Step {steps}': 'Passo {steps}',
  'References outside this context': 'Referências fora deste contexto',
  'Files of the trace ↓': 'Etapas do caminho ↓',
  'Sources ↑ · selection · targets ↓': 'Origens ↑ · seleção · destinos ↓',
  'Context': 'Contexto',
  'skill': 'skill',
  'agent': 'subagente',
  'command': 'comando',
  'output style': 'estilo de saída',
  'workflow': 'workflow',
  'settings': 'configurações',
  'hooks': 'hooks',
  'MCP servers': 'servidores MCP',
  'permissions': 'permissões',
  // Context
  'masked by {by}': 'mascarado por {by}',
  'masked': 'mascarado',
  'below the opened folder': 'abaixo da pasta aberta',
  'no trigger': 'sem gatilho',
  'past the cut': 'depois do corte',
  '{size} past the cut': '{size} depois do corte',
  'lines {from} to {to}': 'linhas {from} a {to}',
  '{size} after the ceiling': '{size} depois do teto',
  'after the ceiling': 'depois do teto',
  'over the size limit': 'acima do limite de tamanho',
  'cut at the ceiling': 'cortado no teto',
  'the {name} in {folder} takes precedence': 'o {name} em {folder} tem precedência',
  'a CLAUDE.md takes precedence': 'um CLAUDE.md tem precedência',
  'not cited in MEMORY.md': 'não citado no MEMORY.md',
  'disabled': 'desativado',
  'excluded': 'excluído',
  'project marked untrusted': 'projeto marcado como não confiável',
  'project trusted': 'projeto confiável',
  'no decision on trust': 'sem decisão de confiança',
  'approved in the settings: {names}': 'aprovados nas configurações: {names}',
  'approved by the project, once the folder is trusted: {names}':
    'aprovados pelo projeto, quando a pasta for confiável: {names}',
  'asked for at the start: {names}': 'pedidos no início: {names}',
  'rejected in the settings: {names}': 'recusados nas configurações: {names}',
  'the settings that approve servers were not all read':
    'nem todas as configurações que aprovam servidores foram lidas',
  'turned off: {names}': 'desligados: {names}',
  '{count} hook of an event the harness does not run: {events} | {count} hooks of events the harness does not run: {events}':
    '{count} hook de um evento que o harness não roda: {events} | {count} hooks de eventos que o harness não roda: {events}',
  'not selected': 'não selecionado',
  'no description': 'sem descrição',
  'extension outside the convention': 'extensão fora da convenção',
  'not read automatically': 'não é lido automaticamente',
  'only valid in the opened folder': 'só vale na pasta de abertura',
  'above the repository root': 'acima da raiz do repositório',
  'the import points to {path}': 'o import aponta para {path}',
  'cited in MEMORY.md only past the cut': 'citado no MEMORY.md só depois do corte',
  'no name': 'sem name',
  'when {folder} is read': 'ao ler {folder}',
  'paths: {patterns}': 'paths: {patterns}',
  'globs: {patterns}': 'globs: {patterns}',
  'chosen by the model': 'escolhido pelo modelo',
  'when mentioned': 'ao ser citado',
  'when invoked': 'ao ser invocado',
  'cited in {by}': 'citado no {by}',
  'in the index': 'no índice',
  'outside the index': 'fora do índice',
  'in the index, past the cut': 'no índice, após o corte',
  'ceiling {size}': 'teto {size}',
  'rejected': 'recusado',
  'turned off': 'desligado',
  'asked for at the start': 'pedido no início',
  'approved once the folder is trusted': 'aprovado quando a pasta for confiável',
  'What is not seen': 'O que não é visto',
  '{kept} of {total} lines enter': 'entram {kept} de {total} linhas',
  'cut at {limit} lines': 'cortado em {limit} linhas',
  'cut at {limit} bytes': 'cortado em {limit} bytes',
  'Claude Code': 'Claude Code',
  'Codex': 'Codex',
  'Cursor': 'Cursor',
  'Antigravity': 'Antigravity',
  'User': 'Usuário',
  'Above the project': 'Acima do projeto',
  'At the start': 'No início',
  'Description only': 'Só a descrição',
  'On demand': 'Sob demanda',
  'Configuration': 'Configuração',
  'Does not enter': 'Não entra',
  'Reading…': 'Lendo…',
  'MCP servers: {names}': 'servidores MCP: {names}',
  'Context of {name}': 'Contexto de {name}',
  'Context: what each harness loads in a session started in this folder':
    'Contexto: o que cada harness carrega numa sessão iniciada nesta pasta',
  'Linked to {project}': 'Ligadas a {project}',
  'Listed in part': 'Listada em parte',
  'Facts read': 'Fatos lidos',
  'No settings read': 'Nenhuma configuração lida',
  'Text shown when editing': 'Texto mostrado ao editar',
  'more hooks, not listed': 'mais hooks, não listados',
  'too large to read': 'grande demais para ler',
  'not valid: nothing read': 'inválido: nada lido',
  'could not be read': 'não pôde ser lido',
  'Lines {from} to {to}: do not enter': 'Linhas {from} a {to}: não entram',
  'Editing stays on in <path>{folder}</path>.': 'A permissão fica ligada em <path>{folder}</path>.',
  'JSON files here can hold credentials, and the editor shows their whole text.':
    'Os JSON daqui podem guardar credenciais, e o editor mostra o texto inteiro.',
  'What points to the selection': 'Quem aponta para a seleção',
  'File being inspected': 'Arquivo em inspeção',
  'Where the selection points': 'Para onde a seleção aponta',
  '{count} relation: {source} → {target} | {count} relations: {source} → {target}':
    '{count} relação: {source} → {target} | {count} relações: {source} → {target}',
  'contains · +{count} level | contains · +{count} levels':
    'contém · +{count} nível | contém · +{count} níveis',
  'Architecture map': 'Mapa da arquitetura',
  'Evidence of the arrow': 'Evidências da seta',
  '{count} relation between these files | {count} relations between these files':
    '{count} relação entre estes arquivos | {count} relações entre estes arquivos',
  'Close the evidence of the arrow': 'Fechar evidências da seta',
  '{relation} · line {line}': '{relation} · linha {line}',

  // Editor
  'Edit': 'Editar',
  '{extension} is not editable here: the app edits Markdown and some JSON':
    '{extension} ainda não é editável aqui: o app edita Markdown e alguns JSON',
  'A file without extension is not editable here: the app edits Markdown and some JSON':
    'Arquivo sem extensão não é editável aqui: o app edita Markdown e alguns JSON',
  '{name} is not editable here: of the JSON files, the app edits {names}':
    '{name} não é editável aqui: dos arquivos JSON, o app edita {names}',
  'Larger than {size}: not editable here': 'Arquivo acima de {size}: não é editável aqui',
  'Symbolic link: not editable here': 'Link simbólico: não é editável aqui',
  'Not a file of the scan: not editable here': 'Não é um arquivo da leitura: não é editável aqui',
  'No answer from the server.': 'Sem resposta do servidor.',
  'Editing stays on in this project.': 'A permissão fica ligada neste projeto.',
  'Allow editing': 'Permitir edição',
  'Invalid session. Reopen the app.': 'Sessão inválida. Reabra o aplicativo.',
  'Checking the file on disk…': 'Conferindo o arquivo no disco…',
  'The folder of this project moved or no longer exists. Rescan the projects.':
    'A pasta deste projeto mudou de lugar ou não existe mais. Releia os projetos.',
  'Reload from disk': 'Recarregar do disco',

  'In {project}, you can edit {count} Markdown or JSON file. Changes to instructions, skills or hooks can make agents run commands. | In {project}, you can edit {count} Markdown or JSON files. Changes to instructions, skills or hooks can make agents run commands.':
    'Em {project}, você pode editar {count} arquivo Markdown ou JSON. Alterar instruções, skills ou hooks pode levar agentes a executar comandos. | Em {project}, você pode editar {count} arquivos Markdown ou JSON. Alterar instruções, skills ou hooks pode levar agentes a executar comandos.',

  // Edit refusals
  'Editing cannot be turned on in the system root, the home folder or a folder above it: it would reach the documents and agent settings of every project.':
    'A edição não pode ser ligada na raiz do sistema, na pasta pessoal nem numa pasta acima dela: ela alcançaria os documentos e as configurações de agentes de todos os projetos.',
  'Editing is not on in the open project that contains this file.':
    'A edição não está ligada no projeto aberto que contém este arquivo.',
  'The project is not open or not available. Rescan the projects.':
    'O projeto informado não está aberto ou não está disponível. Releia os projetos.',
  'This path is not a file of the current scan of this project. Rescan the projects.':
    'Este caminho não é um arquivo da leitura atual deste projeto. Releia os projetos.',
  'Files of the app state are not editable.': 'Arquivos do estado do aplicativo não são editáveis.',
  'This path is protected by AAE_PROTECTED_PATHS or by protected-paths.txt. Taking off the list the entry that protects this project allows editing, and also creation and state of any program in that path.':
    'Este caminho está protegido por AAE_PROTECTED_PATHS ou por protected-paths.txt. Tirar da lista a entrada que protege este projeto libera a edição, e libera também criação e estado de qualquer programa nesse caminho.',
  'This path is protected by AAE_PROTECTED_PATHS or by protected-paths.txt. Editing respects that list too.':
    'Este caminho está protegido por AAE_PROTECTED_PATHS ou por protected-paths.txt. A edição também respeita essa lista.',
  'On disk, this path is not a regular file or goes through a symbolic link. Rescan the projects.':
    'No disco, este caminho não é um arquivo regular ou passa por um link simbólico. Releia os projetos.',
  'The file has more than one name (a hard link); saving would split the names.':
    'O arquivo tem mais de um nome (link físico); salvar separaria os nomes.',
  'The file belongs to another user.': 'O arquivo pertence a outro usuário.',
  'The system did not let the app keep the group of the file. Nothing was saved.':
    'O sistema não deixou manter o grupo do arquivo. Nada foi salvo.',
  'The file has no write permission.': 'O arquivo está sem permissão de escrita.',
  'The file has a null byte: it looks binary.': 'O arquivo tem byte nulo: parece binário.',
  'The file is not valid UTF-8 text.': 'O arquivo não é texto UTF-8 válido.',
  'The file mixes line breaks or has a lone carriage return.':
    'O arquivo mistura quebras de linha ou tem \\r solto.',
  'The text cannot be saved: it starts with a BOM (U+FEFF), or has a null byte or a character that does not exist in UTF-8.':
    'O texto enviado não pode ser salvo: começa com um BOM (U+FEFF) ou tem byte nulo ou um caractere que não existe em UTF-8.',
  'The file, or the new text, is larger than 256 KiB.':
    'O arquivo, ou o texto novo, passa de 256 KiB.',
  'The file changed on disk after it was opened for editing. Nothing was saved.':
    'O arquivo mudou no disco depois de aberto para edição. Nada foi salvo.',
  'The file, or a folder of its path, no longer exists on disk.':
    'O arquivo, ou uma pasta do caminho, não existe mais no disco.',
  'The folder of the file was moved or replaced during the save. Nothing was saved.':
    'A pasta do arquivo foi movida ou trocada durante a gravação. Nada foi salvo.',
  'Could not save the file. Nothing was saved.':
    'Não foi possível salvar o arquivo. Nada foi salvo.',
  'Could not confirm whether the file was replaced. Read the file again before saving again.':
    'Não foi possível confirmar se o arquivo foi trocado. Releia o arquivo antes de salvar de novo.',
  'Editor of {name}': 'Editor de {name}',
  'Text of {name}': 'Texto de {name}',
  'Save': 'Salvar',
  'Save the file (Ctrl+S)': 'Salvar o arquivo (Ctrl+S)',
  'Saving…': 'Salvando…',
  'Could not copy the text.': 'Não foi possível copiar o texto.',
  'Close editor': 'Fechar editor',
  'Line {line}, column {column}': 'Linha {line}, coluna {column}',
  'L{line}, C{column}': 'L{line}, C{column}',
  'Undo': 'Desfazer',
  'Undo the last save?': 'Desfazer a última gravação?',
  'Only the draft will be discarded. The file on disk will stay as it is.':
    'Só o rascunho será descartado. O arquivo no disco continuará como está.',
  'Save over the version on disk?': 'Salvar sobre a versão do disco?',
  'You kept your text over a newer version on disk. Saving replaces that version; what it changes:':
    'Você manteve o seu texto sobre uma versão mais nova do disco. Salvar substitui essa versão; o que muda:',
  'Undo returns the file to the previous text and discards what you typed after saving.':
    'Desfazer volta o arquivo ao texto anterior e descarta o que você digitou depois de salvar.',
  'the system did not confirm the save to disk': 'o sistema não confirmou a gravação em disco',
  'rescanning the projects…': 'relendo os projetos…',
  'Rescan': 'Reler',
  '{title} ({target}), line {line}': '{title} ({target}), linha {line}',
  '{title}, line {line}': '{title}, linha {line}',
  '{count} resolved in other files | {count} resolved in other files':
    '{count} resolvida em outros arquivos | {count} resolvidas em outros arquivos',
  '{count} new in other files | {count} new in other files':
    '{count} nova em outros arquivos | {count} novas em outros arquivos',
  'the file changed again on disk after your save':
    'o arquivo mudou de novo no disco depois da sua gravação',
  'not verified in this scan': 'não verificado nesta leitura',
  'the file is no longer in the scan': 'o arquivo não está mais na leitura',
  'Not saved: the file on disk is still the one you opened.':
    'Não salvo: o arquivo no disco ainda é o que você abriu.',
  'No answer from the server. Your text stays in this window.':
    'Sem resposta do servidor. Seu texto continua nesta janela.',
  'Try again': 'Tentar de novo',
  'The file no longer exists on disk. The app does not create it again; your text stays in the list of unsaved documents.':
    'O arquivo não existe mais no disco. O app não o recria; seu texto fica na lista de documentos não salvos.',
  'Allow and save': 'Permitir e salvar',
  'Another program is changing this file without changing its text; try again.':
    'Outro programa está mexendo neste arquivo sem mudar o conteúdo; tente de novo.',
  'The file changed on disk since you opened it.': 'O arquivo mudou no disco desde que você abriu.',
  'What you changed': 'O que você mudou',
  'What changed on disk': 'O que mudou no disco',
  'Keep my text': 'Manter meu texto',
  'Keeps your text over the new version on disk; saving then shows what of that version it undoes.':
    'Mantém o seu texto sobre a versão nova do disco; a gravação mostra antes o que dessa versão ela desfaz.',
  'Discard my text': 'Descartar meu texto',
  'Copy my text': 'Copiar meu texto',
  'What the save changes on disk': 'O que a gravação muda no disco',
  'Confirm save': 'Confirmar gravação',
  'Too many changes to compare line by line: shown as one block replaced.':
    'Mudanças demais para comparar linha a linha: mostradas como um bloco substituído.',
  'No difference.': 'Nenhuma diferença.',
  'Added:': 'Incluída:',
  'Removed:': 'Excluída:',
  '{count} more line not shown | {count} more lines not shown':
    'mais {count} linha não mostrada | mais {count} linhas não mostradas',
  'Stale scan: {count} file saved after the scan of {time} | Stale scan: {count} files saved after the scan of {time}':
    'Leitura desatualizada: {count} arquivo salvo depois da leitura de {time} | Leitura desatualizada: {count} arquivos salvos depois da leitura de {time}',
  'Stale scan: {count} file saved after the scan | Stale scan: {count} files saved after the scan':
    'Leitura desatualizada: {count} arquivo salvo depois da leitura | Leitura desatualizada: {count} arquivos salvos depois da leitura',
  'Unsaved documents': 'Documentos não salvos',
  'No unsaved documents.': 'Nenhum documento não salvo.',
  'Show text': 'Mostrar texto',
  'Unsaved draft in this window': 'Rascunho não salvo nesta janela',
  'Resume': 'Retomar',
  'Discard…': 'Descartar…',
  'Discard': 'Descartar',
  'Discard the unsaved text of {name}?': 'Descartar o texto não salvo de {name}?',
  'Not saved': 'Não salvo',
  'Changed on disk': 'Mudou no disco',
  'No longer on disk': 'Não existe mais no disco',
  'Not in the current scan': 'Fora da leitura atual',
  'Editing off in this project': 'Edição desligada neste projeto',
  'Close the project?': 'Fechar o projeto?',
  'Switch projects?': 'Trocar de projeto?',
  '{count} document has unsaved edits in {projects}. It stays in the list of unsaved documents, only to copy. | {count} documents have unsaved edits in {projects}. They stay in the list of unsaved documents, only to copy.':
    '{count} documento tem edição não salva em {projects}. Ele continua na lista de documentos não salvos, só para copiar. | {count} documentos têm edição não salva em {projects}. Eles continuam na lista de documentos não salvos, só para copiar.',
  'Turn off editing in {project}?': 'Desligar a edição em {project}?',
  'Turn off editing': 'Desligar edição',
  '{count} document has unsaved edits in {project}. It stays in the list of unsaved documents; saving it needs editing on again. | {count} documents have unsaved edits in {project}. They stay in the list of unsaved documents; saving them needs editing on again.':
    '{count} documento tem edição não salva em {project}. Ele continua na lista de documentos não salvos; para salvá-lo, ligue a edição de novo. | {count} documentos têm edição não salva em {project}. Eles continuam na lista de documentos não salvos; para salvá-los, ligue a edição de novo.',
  'Editing on: {project}': 'Edição ligada: {project}',
  'Editing on': 'Edição ligada',
  'Editing on: {count} project | Editing on: {count} projects':
    'Edição ligada: {count} projeto | Edição ligada: {count} projetos',
  'Editing on: {count} folder | Editing on: {count} folders':
    'Edição ligada: {count} pasta | Edição ligada: {count} pastas',
  'Editing is on: the editor saves to the files of these projects':
    'Edição ligada: o editor grava nos arquivos destes projetos',
  'Editing is on: the editor saves to the files of these folders':
    'Edição ligada: o editor grava nos arquivos destas pastas',
  'Turn off editing in {project}': 'Desligar edição em {project}',
  '{count} unsaved | {count} unsaved': '{count} não salvo | {count} não salvos',
  '{count} unsaved document | {count} unsaved documents':
    '{count} documento não salvo | {count} documentos não salvos',

  // Editor status
  'Saved': 'Salvo',
  'Save undone': 'Gravação desfeita',
  'Nothing new to save': 'Nada novo para salvar',
  'L{line} resolved': 'L{line} resolvida',
  'checked by reading again': 'conferido relendo o arquivo',
  'not confirmed on disk': 'sem confirmação do disco',
  'Undo the last save': 'Desfazer a última gravação',
  'Lines added and removed': 'Linhas incluídas e excluídas',
  'Copy your text': 'Copiar o seu texto',
  'Changed on disk since you opened it': 'Mudou no disco desde que você abriu',
  'Resolve…': 'Resolver…',
  'Compare the two versions and decide': 'Comparar as duas versões e decidir',
  'Go to the observation': 'Ir até a observação',
  'Not saved; the disk did not change': 'Não salvo; o disco não mudou',
  'No answer from the server': 'Sem resposta do servidor',
  'The file no longer exists': 'O arquivo não existe mais',
  'The project folder moved': 'A pasta do projeto mudou',
  'Another program is changing the file': 'Outro programa está mudando o arquivo',
  'More editor actions': 'Mais ações do editor',
  'Invalid session; reopen the app': 'Sessão inválida; reabra o aplicativo',
  'A file of the app state': 'Arquivo do estado do app',
  'Protected path': 'Caminho protegido',
  'Not an editable type': 'Tipo não editável',
  'Invalid JSON; nothing saved': 'JSON inválido; nada salvo',
  'Not a regular file on disk': 'Não é um arquivo comum no disco',
  'A file with more than one name': 'Arquivo com mais de um nome',
  'A file of another user': 'Arquivo de outro usuário',
  'Could not keep the file group': 'Não deu para manter o grupo',
  'No write permission': 'Sem permissão de escrita',
  'The file looks binary': 'O arquivo parece binário',
  'Not valid UTF-8 text': 'Não é texto UTF-8 válido',
  'Mixed line breaks': 'Quebras de linha misturadas',
  'A character that cannot be saved': 'Caractere que não se grava',
  'Larger than 256 KiB': 'Maior que 256 KiB',
  'Changed on disk; nothing saved': 'Mudou no disco; nada salvo',
  'The folder moved while saving': 'A pasta mudou durante a gravação',
  'Could not save the file': 'Não foi possível salvar',
  'Save not confirmed': 'Gravação não confirmada',
  'The server refused the save': 'O servidor recusou a gravação',
  'The server refused the save.': 'O servidor recusou a gravação.',
  'Invalid JSON: line {line}, column {column}': 'JSON inválido: linha {line}, coluna {column}',
  'Not strict JSON: saved without a check': 'JSON não estrito: grava sem conferir',
  'The file on disk is not strict JSON (a comment or a trailing comma, say), so the app saves it without checking its syntax.':
    'O arquivo no disco não é JSON estrito (um comentário ou uma vírgula no fim, por exemplo), e o app o grava sem conferir a sintaxe.',

  'The file changed on disk': 'O arquivo mudou no disco',
  'Decide later': 'Decidir depois',

  'refresh list': 'atualizar lista',
  '{count} new observation since the editor opened | {count} new observations since the editor opened':
    '{count} observação nova desde que o editor abriu | {count} observações novas desde que o editor abriu',
  'Evidence of {source} → {target} · line {line}':
    'Evidência de {source} → {target} · linha {line}',
  'Evidence of {source} → {target}': 'Evidência de {source} → {target}',
  'Back to the file': 'Voltar ao arquivo',
  'Clear highlight': 'Limpar destaque',

  'Show changes': 'Ver mudanças',
  'Resolve the conflict first': 'Resolva o conflito antes',
  'Nothing changed yet: type or save first': 'Nada mudou ainda: digite ou salve antes',
  'Back to the text to edit (Esc)': 'Voltar ao texto para editar (Esc)',
  'Show in the text what saving will change': 'Mostrar no texto o que salvar vai mudar',
  'Show in the text what the last save changed': 'Mostrar no texto o que a última gravação mudou',
  'Changes in {name}': 'Mudanças em {name}',
  'one block replaced': 'um bloco substituído',
  'Too many changes to compare line by line.': 'Mudanças demais para comparar linha a linha.',
  '{count} line replaced as one block | {count} lines replaced as one block':
    '{count} linha substituída em bloco | {count} linhas substituídas em bloco',

  'Your text was discarded': 'Seu texto foi descartado',
  'The editor took the version on disk; Undo gives your text back.':
    'O editor ficou com a versão do disco; Desfazer devolve o seu texto.',
  'Give your text back': 'Devolver o seu texto',

  'The operation could not be completed.': 'Não foi possível concluir a operação.',
  '{count} text file listed but not analyzed ({bytes} bytes) | {count} text files listed but not analyzed ({bytes} bytes)':
    '{count} arquivo de texto listado, mas não analisado ({bytes} bytes) | {count} arquivos de texto listados, mas não analisados ({bytes} bytes)',
};

export const ptBRServer: Pack = {
  'A merge, rebase, cherry-pick or revert is in progress in this repository. Finish it in Git first. Nothing was committed.':
    'Há um merge, rebase, cherry-pick ou revert em andamento. Conclua a operação no Git antes de criar um commit.',
  'Another Git program is using the staging area of this repository (index.lock). Try again. Nothing was committed.':
    'Outro processo está usando a área de preparação do Git (index.lock). Tente novamente. Nenhum commit foi criado.',
  'Choose at least one file to commit.': 'Escolha pelo menos um arquivo para o commit.',
  'Git could not finish. Nothing was committed.':
    'O Git não conseguiu concluir a operação. Nenhum commit foi criado.',
  'Git could not {action}: {detail}': 'O Git não conseguiu {action}: {detail}',
  'Git has no author for the commit: set user.name and user.email in the Git configuration. Nothing was committed.':
    'Falta configurar o autor. Defina user.name e user.email no Git. Nenhum commit foi criado.',
  'This version is missing from the local repository. Fetch it in Git to view the changes.':
    'Esta versão não está no repositório local. Busque-a pelo Git para ver as diferenças.',
  'Git is not installed or is not in the PATH of the app.':
    'O Git não está instalado ou não está no PATH do aplicativo.',
  'Git refuses this repository because it belongs to another user (safe.directory).':
    'O Git recusou o repositório porque ele pertence a outro usuário (safe.directory).',
  'Git took more than {seconds} seconds to {action} and was stopped. Nothing was committed.':
    'O Git levou mais de {seconds} segundos para {action} e foi interrompido. Nenhum commit foi criado.',
  'The changes of this project are no longer the ones listed: a file, the staging area or the current commit changed. List the changes again. Nothing was committed.':
    'Um arquivo, a área de preparação ou o commit atual mudou. Atualize a lista e confira as alterações. Nenhum commit foi criado.',
  'The chosen files have no change to commit. Nothing was committed.':
    'Os arquivos escolhidos não têm alterações para incluir no commit.',
  'The commit message is longer than 64 KiB.': 'A mensagem do commit ultrapassa 64 KiB.',
  'The commit message must be text without a null byte.':
    'A mensagem do commit precisa ser um texto sem bytes nulos.',
  'The commit {hash} was created, but the staging area of the repository could not be updated ({cause}). Run git status before the next commit.':
    'O commit {hash} foi criado, mas não foi possível atualizar a área de preparação ({cause}). Execute git status antes do próximo commit.',
  'The repository has files with unresolved conflicts. Resolve them in Git first. Nothing was committed.':
    'Resolva os conflitos no Git antes de continuar. Nenhum commit foi criado.',
  'The repository is not on a branch (detached HEAD). Switch to a branch in Git first. Nothing was committed.':
    'O repositório está em detached HEAD. Mude para uma branch no Git antes de criar um commit.',
  'The selection must be a list of absolute paths.':
    'A seleção precisa ser uma lista de caminhos absolutos.',
  'This project is not inside the working tree of a Git repository.':
    'Este projeto não está na árvore de trabalho de um repositório Git.',
  'Too many files were chosen for one commit.': 'Há arquivos demais para um único commit.',
  'Write a commit message.': 'Escreva uma mensagem para o commit.',
  'build the commit': 'montar o commit',
  'find the repository': 'localizar o repositório',
  'move the branch': 'atualizar a branch',
  'no message': 'sem mensagem',
  'read the attributes': 'ler os atributos',
  'read the author of the commit': 'ler o autor do commit',
  'read the changes': 'ler as alterações',
  'read the configuration': 'ler a configuração',
  'read the current branch': 'ler a branch atual',
  'read the current commit': 'ler o commit atual',
  'A file and a directory would replace each other. Handle this change in Git to avoid removing unselected files. Nothing was committed.':
    'Um arquivo substituiria uma pasta ou vice-versa. Faça essa alteração pelo Git para preservar os arquivos não selecionados. Nenhum commit foi criado.',
  'read the staging area': 'ler a área de preparação',
  'reserve the staging area': 'reservar a área de preparação',
  'store the files': 'armazenar os arquivos',
  'update the staging area': 'atualizar a área de preparação',
  '{path} has staged changes that differ from the file on disk. Commit or unstage them in Git first. Nothing was committed.':
    'A versão preparada de {path} difere do arquivo no disco. Faça o commit dela ou remova-a da área de preparação no Git. Nenhum commit foi criado.',
  '{path} is not among the changes of this project that can be committed. List the changes again.':
    '{path} não está entre as alterações disponíveis para commit neste projeto. Atualize a lista.',
  'The file changed on disk. Rescan and review it before deleting.':
    'O arquivo mudou no disco. Releia o projeto e confira o arquivo antes de excluir.',
  'Could not delete the file ({cause}).': 'Não foi possível excluir o arquivo ({cause}).',
  'Could not confirm the deletion. Rescan before trying again.':
    'Não foi possível confirmar a exclusão. Releia o projeto antes de tentar novamente.',
  'File deleted. Rescan to update the project.':
    'Arquivo excluído. Releia o projeto para atualizar a tela.',
  // Scanner
  'Target not found: {raw}': 'Destino não encontrado: {raw}',
  'Hook only in .claude/settings.local.json, a file kept out of version control: {command}':
    'Hook só em .claude/settings.local.json, arquivo mantido fora do controle de versão: {command}',
  'Hook script outside the project: {target}': 'Script de hook fora do projeto: {target}',
  'Hook script called directly, without permission to execute: {target}':
    'Script de hook chamado diretamente, sem permissão de execução: {target}',
  'A name written without a folder matches no inventoried file: {raw}. It may be a runtime artifact, an example or a placeholder; it is not treated as a broken path.':
    'Nome citado sem diretório não corresponde a nenhum arquivo do inventário: {raw}. Pode ser artefato de execução, exemplo ou marcador; não é tratado como caminho quebrado.',
  'Inventory limit reached in {root} ({budget} items per root in this workspace): folders read in part: {partial}; folders not read: {unread}; items left out of the inventory: {omitted}. The cut affects both sides: findings may be missing in those folders, and references into them are checked only for existence. Open a subfolder for a complete scan.':
    'Limite de inventário atingido em {root} ({budget} elementos por raiz neste workspace): {partial} pasta(s) lida(s) em parte e {unread} não lida(s), com {omitted} elemento(s) fora do inventário. O corte afeta os dois lados: pode faltar achado nessas pastas, e referências para dentro delas são conferidas só por existência. Abra um subdiretório para uma leitura completa.',
  'Inventory limit reached in {root} ({budget} items per root in this workspace): folders read in part: {partial}; folders not read: {unread}; items left out of the inventory: at least {omitted}. The cut affects both sides: findings may be missing in those folders, and references into them are checked only for existence. Open a subfolder for a complete scan.':
    'Limite de inventário atingido em {root} ({budget} elementos por raiz neste workspace): {partial} pasta(s) lida(s) em parte e {unread} não lida(s), com no mínimo {omitted} elemento(s) fora do inventário. O corte afeta os dois lados: pode faltar achado nessas pastas, e referências para dentro delas são conferidas só por existência. Abra um subdiretório para uma leitura completa.',
  'Inventory limit reached in {root} ({budget} items per root in this workspace): folders read in part: {partial}; folders not read: {unread}; items left out of the inventory: {omitted}. Entry or skill files (AGENTS.md, CLAUDE.md, SKILL.md) left out: {entries}, such as {example}. The cut affects both sides: findings may be missing in those folders, and references into them are checked only for existence. Open a subfolder for a complete scan.':
    'Limite de inventário atingido em {root} ({budget} elementos por raiz neste workspace): {partial} pasta(s) lida(s) em parte e {unread} não lida(s), com {omitted} elemento(s) fora do inventário. {entries} arquivo(s) de entrada ou de skill (AGENTS.md, CLAUDE.md, SKILL.md) ficaram fora, como {example}. O corte afeta os dois lados: pode faltar achado nessas pastas, e referências para dentro delas são conferidas só por existência. Abra um subdiretório para uma leitura completa.',
  'Inventory limit reached in {root} ({budget} items per root in this workspace): folders read in part: {partial}; folders not read: {unread}; items left out of the inventory: at least {omitted}. Entry or skill files (AGENTS.md, CLAUDE.md, SKILL.md) left out: {entries}, such as {example}. The cut affects both sides: findings may be missing in those folders, and references into them are checked only for existence. Open a subfolder for a complete scan.':
    'Limite de inventário atingido em {root} ({budget} elementos por raiz neste workspace): {partial} pasta(s) lida(s) em parte e {unread} não lida(s), com no mínimo {omitted} elemento(s) fora do inventário. {entries} arquivo(s) de entrada ou de skill (AGENTS.md, CLAUDE.md, SKILL.md) ficaram fora, como {example}. O corte afeta os dois lados: pode faltar achado nessas pastas, e referências para dentro delas são conferidas só por existência. Abra um subdiretório para uma leitura completa.',
  'The file must have a normalized absolute path.':
    'O arquivo deve ter um caminho absoluto normalizado.',
  'Listed, but not read: it is not a regular file.':
    'Elemento listado, mas não lido: não é um arquivo regular.',
  'Reference repeated in {count} evidence locations: {source} → {target}. It may be intentional; it does not prove runtime noise.':
    'Referência repetida em {count} locais de evidência: {source} → {target}. Pode ser intencional; não comprova ruído de execução.',
  'Concentration of references: {count} distinct explicit targets (threshold: {threshold}). Review the organization; a count does not prove inefficiency.':
    'Concentração de referências: {count} destinos explícitos distintos (limiar: {threshold}). Revise a organização; quantidade não comprova ineficiência.',
  'Structural cycle: {count} files in a group with a way back through explicit references ({sample}). It does not prove repetition when an agent runs.':
    'Ciclo estrutural: {count} arquivo(s) em um grupo com retorno por referências explícitas ({sample}). Não comprova repetição na execução de um agente.',
  'Open at most {max} folders per workspace.': 'Abra no máximo {max} projetos por workspace.',
  'Folder with a name that is not valid UTF-8: {path}':
    'Pasta com nome que não é UTF-8 válido: {path}',
  'Not a folder: {path}': 'Não é uma pasta: {path}',
  'A name that is not valid UTF-8, left out of the scan: {name}':
    'Nome que não é UTF-8 válido, deixado fora da leitura: {name}',
  'Symbolic link listed without following its target.':
    'Link simbólico listado sem seguir seu destino.',
  'File listed, but not analyzed: text size limit.':
    'Arquivo listado, mas não analisado: limite de tamanho de texto.',
  'Could not analyze: {reason}': 'Não foi possível analisar: {reason}',
  'Text budget of the scan reached: text files listed but not analyzed: {count} ({bytes} bytes). References and findings inside them are not in this scan; each one has analysis “skipped” and the full list is in the audit report.':
    'Orçamento de texto da leitura atingido: {count} arquivo(s) de texto listado(s), mas não analisado(s) ({bytes} bytes). Referências e achados dentro deles não entram nesta leitura; cada um tem análise “skipped” e a lista completa está no relatório audit.',
  'Invalid scope declaration, ignored: {reason}':
    'Declaração de escopo inválida e ignorada: {reason}',
  'The expected list must be a list of marks; it was ignored.':
    'A lista expected deve ser uma lista de marcações; foi ignorada.',
  'The expected list takes at most {max} marks; it has {count} and was ignored whole.':
    'A lista expected admite no máximo {max} marcações; tem {count} e foi ignorada inteira.',
  'Invalid expected mark {index}, ignored: {reason}':
    'Marcação esperada {index} inválida e ignorada: {reason}',
  'Reference with a character that is not valid UTF-8: {raw}':
    'Referência com caractere que não é UTF-8 válido: {raw}',
  'Invalid file URI: {raw}': 'URI de arquivo inválida: {raw}',
  'The reference contains an invalid NUL character.':
    'Referência contém um caractere NUL inválido.',
  'Could not resolve the home folder: {raw}': 'Não foi possível resolver a pasta pessoal: {raw}',
  'Ambiguous wiki reference: {raw}': 'Referência wiki ambígua: {raw}',
  'Ambiguous reference: {raw} ({total} candidates in the inventory; none was chosen).':
    'Referência ambígua: {raw} ({total} candidatos no inventário; nenhum foi escolhido).',
  'Ambiguous reference: {raw} ({total} candidates, {hidden} beyond the inventory; none was chosen).':
    'Referência ambígua: {raw} ({total} candidatos, {hidden} além do inventário; nenhum foi escolhido).',
  'The reference {raw} does not resolve inside the open folder, but the target exists in the same repository (that of {repository}, with .git), outside the open folder: in the ancestor {ancestor} ({above}, {levels} level above the open folder), at {relative}. If this folder is used on its own, the reference is broken; if it is used inside the repository, open its root.':
    'A referência {raw} não resolve dentro do diretório aberto, mas o destino existe no mesmo repositório (o de {repository}, com .git), fora do diretório aberto: no ancestral {ancestor} ({above}, {levels} nível acima do diretório aberto), em {relative}. Se este diretório é usado sozinho, a referência está quebrada; se é usado dentro do repositório, abra a raiz dele.',
  'The reference {raw} does not resolve inside the open folder, but the target exists in the same repository (that of {repository}, with .git), outside the open folder: in the ancestor {ancestor} ({above}, {levels} levels above the open folder), at {relative}. If this folder is used on its own, the reference is broken; if it is used inside the repository, open its root.':
    'A referência {raw} não resolve dentro do diretório aberto, mas o destino existe no mesmo repositório (o de {repository}, com .git), fora do diretório aberto: no ancestral {ancestor} ({above}, {levels} níveis acima do diretório aberto), em {relative}. Se este diretório é usado sozinho, a referência está quebrada; se é usado dentro do repositório, abra a raiz dele.',
  'Unverifiable absence: {raw}. The inventory and the existence index reached their limit ({files} and {lookup} items), and the target may be in the part not listed; open a subfolder for a complete scan.':
    'Ausência não verificável: {raw}. O inventário e o índice de existência atingiram o limite ({files} e {lookup} elementos), e o destino pode estar na parte não listada; abra um subdiretório para uma leitura completa.',
  'Unverifiable absence: [[{raw}]]. The header of some Markdown file of this root that was not analyzed could not be read, and it may declare that name in the frontmatter (name:).':
    'Ausência não verificável: [[{raw}]]. O cabeçalho de algum Markdown não analisado desta raiz não pôde ser lido, e ele pode declarar esse nome no frontmatter (name:).',
  'Partial analysis: the JSON exceeded the depth limit of the parser.':
    'Análise parcial: JSON excedeu o limite de profundidade do parser.',
  'The root of the manifest must be an object.': 'A raiz do manifesto deve ser um objeto.',
  'objects and relationships must be lists.': 'objects e relationships devem ser listas.',
  'Logical object without a valid path.': 'Objeto lógico sem path válido.',
  'Relationship without a valid source/target.': 'Relacionamento sem source/target válido.',
  'Relationship with an invalid type: it must be text.':
    'Relacionamento com type inválido: deve ser texto.',
  'Invalid manifest: {reason}': 'Manifesto inválido: {reason}',
  'Convention: instructions file in an ancestor folder. It does not affirm the precedence of a runtime.':
    'Convenção: arquivo de instruções em pasta ancestral. Não afirma precedência de um runtime.',
  'No AGENTS.md or CLAUDE.md in {root}.': 'Nenhum AGENTS.md ou CLAUDE.md em {root}.',
  'Limit of {max} relations reached: relations beyond it left out of the scan: {omitted}; reachability, the signals and the resolution counts are computed without them.':
    'Limite de {max} relações atingido: {omitted} relação(ões) além dele ficaram fora da leitura, e a alcançabilidade, os sinais e as contagens de resolução são calculados sem elas.',
  'Scope pattern without effect ({kind}: {pattern}): no reference absorbed and no inventoried file matched. Review or remove the declaration.':
    'Padrão de escopo sem efeito ({kind}: {pattern}): nenhuma referência absorvida e nenhum arquivo inventariado casou. Revise ou remova a declaração.',
  'Exclude pattern without effect ({pattern}): no folder matched. Review or remove the declaration.':
    'Padrão de exclusão sem efeito ({pattern}): nenhuma pasta casou. Revise ou remova a declaração.',
  'Exclude pattern {pattern} matches folders a harness reads, such as {folder}: the reading keeps them ({count}). Narrow the pattern to the folders to leave out.':
    'O padrão de exclusão {pattern} casa com pastas que um harness lê, como {folder}: a leitura as mantém ({count}). Restrinja o padrão às pastas a deixar de fora.',
  'Exclude pattern without effect in this scan ({pattern}): the folders it matches belong to another open project, which reads them by its own declaration; opened alone, this project leaves them out.':
    'Padrão de exclusão sem efeito nesta leitura ({pattern}): as pastas com que ele casa pertencem a outro projeto aberto, que as lê pela própria declaração; aberto sozinho, este projeto as deixa de fora.',
  '{finding} Not conclusive: the scan did not list every folder, and the one the pattern names may be among them.':
    '{finding} Não conclusivo: a leitura não listou todas as pastas, e a que o padrão nomeia pode estar entre elas.',
  'the source file was not read whole (size, inventory limit, folder not read or type not analyzed)':
    'o arquivo de origem não foi lido inteiro (tamanho, limite de inventário, pasta não lida ou tipo não analisado)',
  'one end does not resolve to a definite file (symbolic link, unverifiable absence or several candidates); no link with its other end is reported as missing from the manifest':
    'uma ponta não se resolve num arquivo certo (link simbólico, ausência não verificável ou vários candidatos); nenhum link com a outra ponta dela é dado como fora do manifesto',
  'neither end resolves to a definite file (symbolic link, unverifiable absence or several candidates); no link it could be is reported as missing from the manifest':
    'as duas pontas não se resolvem num arquivo certo (link simbólico, ausência não verificável ou vários candidatos); nenhum link que ela possa ser é dado como fora do manifesto',
  'one end is not a file path (address, anchor, placeholder, variable, wildcard or a path too long)':
    'uma ponta não é caminho de arquivo (endereço, âncora, marcador, variável, curinga ou caminho longo demais)',
  'one end is an agent-architecture.json, which is not a node of another manifest':
    'uma ponta é um agent-architecture.json, que não é nó de outro manifesto',
  'the source has a link the reader did not resolve (symbolic link, unverifiable absence or candidates beyond those listed), and it may be the one of this relation':
    'a origem tem um link que o leitor não resolveu (link simbólico, ausência não verificável ou candidatos além dos listados), e ele pode ser o desta relação',
  'the source has an ambiguous reference, and the target is among the candidates':
    'a origem tem uma referência ambígua, e o destino está entre os candidatos',
  'the source has a link to a folder the reader does not read, and the target is in it':
    'a origem tem um link para uma pasta que o leitor não lê, e o destino está nela',
  'the source writes the path of the target as a link target in a form the reader does not extract (link text over several lines, target or title on another line)':
    'a origem escreve o caminho do destino como destino de link numa forma que o leitor não extrai (texto do link em várias linhas, destino ou título em outra linha)',
  'Manifest relation not checked against the links: {pair}. Reason: {reason}.':
    'Relação do manifesto não conferida com os links: {pair}. Motivo: {reason}.',
  'Manifest relation without a link in the source file: {pair}. With linkedRelationships, each relation has an explicit link from the source file to the target, outside a code block.':
    'Relação do manifesto sem link no arquivo de origem: {pair}. Com linkedRelationships, cada relação tem um link explícito do arquivo de origem para o destino, fora de bloco de código.',
  'Link without a relation in the manifest {manifest}: {raw}. With linkedRelationships, each explicit link between two objects of the manifest is one of its relations.':
    'Link sem relação no manifesto {manifest}: {raw}. Com linkedRelationships, cada link explícito entre dois objetos do manifesto é uma relação dele.',
  'No path by explicit reference from the entries considered: referenced only by files that have no path either: {inbound}. Candidate for review: the file can still be found by search, and the tool does not observe execution.':
    'Sem caminho por referência explícita a partir das entradas consideradas: referenciado apenas por {inbound} arquivo(s) também sem caminho. Candidato a revisão: o arquivo continua localizável por busca e a ferramenta não observa execução.',
  'No path by explicit reference from the entries considered: no other file references it. Candidate for review: the file can still be found by search, and the tool does not observe execution.':
    'Sem caminho por referência explícita a partir das entradas consideradas: nenhum outro arquivo o referencia. Candidato a revisão: o arquivo continua localizável por busca e a ferramenta não observa execução.',
  '{finding} Not conclusive: the scan of this root is partial (inventory cut, text not analyzed or relations cut).':
    '{finding} Não conclusivo: a leitura desta raiz é parcial (inventário cortado, texto não analisado ou relações cortadas).',
  '{finding} Not conclusive: the scan of another root of the workspace is partial, and a file of it may reference this one.':
    '{finding} Não conclusivo: a leitura de outra raiz do workspace é parcial, e um arquivo dela pode citá-lo.',
  'Expected mark without effect ({pattern}): no observation of this project matched it. Review or remove the mark.':
    'Marcação esperada sem efeito ({pattern}): nenhuma observação deste projeto casou com ela. Revise ou remova a marcação.',
  'Expected mark without effect ({pattern}): every observation it matches is taken first by an earlier mark, such as mark {mark}. Review or remove the mark.':
    'Marcação esperada sem efeito ({pattern}): toda observação com que ela casa é tomada antes por uma marcação anterior, como a marcação {mark}. Revise ou remova a marcação.',
  'Expected mark without effect ({pattern}): it took no observation. Whether an earlier mark takes first what it matches was not checked, past the limit of {max} comparisons in a scan. Review or remove the mark.':
    'Marcação esperada sem efeito ({pattern}): ela não tomou nenhuma observação. Se uma marcação anterior toma antes o que ela casa não foi conferido, passado o limite de {max} comparações numa leitura. Revise ou remova a marcação.',
  '{finding} Not conclusive: the scan is partial, and what the mark covers may be in what was not read.':
    '{finding} Não conclusivo: a leitura é parcial, e o que a marcação cobre pode estar no que não foi lido.',
  'Select two files of the workspace.': 'Selecione dois arquivos do workspace.',
  'Invalid direction.': 'Direção inválida.',
  // Scope
  '{kind}: each pattern must be a text of 1 to {max} characters.':
    '{kind}: cada padrão deve ser um texto de 1 a {max} caracteres.',
  '{kind}: a pattern with a backslash, a control character or a text direction mark is not accepted.':
    '{kind}: padrão com barra invertida, caractere de controle ou marca de direção de texto não é aceito.',
  '{kind}: a pattern with a character that is not valid UTF-8 (a JSON escape such as \\udcff) is not accepted.':
    '{kind}: padrão com caractere que não é UTF-8 válido (escape de JSON como \\udcff) não é aceito.',
  '{kind}: the pattern {pattern} must be relative to the root, without a leading /.':
    '{kind}: o padrão {pattern} deve ser relativo à raiz, sem / inicial.',
  '{kind}: the pattern {pattern} has an empty, "." or ".." segment.':
    '{kind}: o padrão {pattern} tem segmento vazio, "." ou "..".',
  'The scope declaration must be a JSON object.': 'A declaração de escopo deve ser um objeto JSON.',
  'Unknown field in the scope declaration: {sample} (and {more} more).':
    'Campo desconhecido na declaração de escopo: {sample} (e mais {more}).',
  'Unknown field in the scope declaration: {sample}.':
    'Campo desconhecido na declaração de escopo: {sample}.',
  'Incompatible scope version; use version: 1 or 2.':
    'Versão de escopo incompatível; use version: 1 ou 2.',
  'exclude: the pattern {pattern} would leave out the whole root.':
    'exclude: o padrão {pattern} deixaria de fora a raiz inteira.',
  'exclude: the pattern {pattern} may leave out {folder}, a folder a harness reads.':
    'exclude: o padrão {pattern} pode deixar de fora {folder}, uma pasta que um harness lê.',
  '{kind} must be a list of patterns.': '{kind} deve ser uma lista de padrões.',
  'The scope declaration takes at most {max} patterns in all.':
    'A declaração de escopo admite no máximo {max} padrões no total.',
  '{kind}: repeated pattern.': '{kind}: padrão repetido.',
  // Project marks
  'a mark must be a JSON object.': 'uma marcação deve ser um objeto JSON.',
  'unknown field {sample}; a mark has code, in, to and reason.':
    'campo desconhecido {sample}; uma marcação tem code, in, to e reason.',
  'code must be one of {codes}.': 'code deve ser um destes: {codes}.',
  'in is required: the path or the pattern of the files.':
    'in é obrigatório: o caminho ou o padrão dos arquivos.',
  'to does not apply to unreachable, which has no target.':
    'to não se aplica a unreachable, que não tem destino.',
  'to must be a text of 1 to {max} characters.': 'to deve ser um texto de 1 a {max} caracteres.',
  '{field} cannot have control characters or text direction marks.':
    '{field} não pode ter caracteres de controle nem marcas de direção do texto.',
  '{field}: a text with a character that is not valid UTF-8 (a JSON escape such as \\udcff) is not accepted.':
    '{field}: texto com caractere que não é UTF-8 válido (escape de JSON como \\udcff) não é aceito.',
  'reason is required: a text of 1 to {max} characters.':
    'reason é obrigatório: um texto de 1 a {max} caracteres.',
  // Audit
  './ mention that does not exist from the folder of the file, resolved from the opened root; write the path without ./ if it is relative to the root, or fix it from the file.':
    'Menção ./ que não existe a partir da pasta do arquivo, resolvida a partir da raiz aberta; escreva o caminho sem ./ se ele é relativo à raiz, ou corrija-o a partir do arquivo.',
  '../ mention that does not exist from the folder of the file, resolved from an opened root that holds it, as from a working directory; write the path from the file so as not to depend on where the agent runs.':
    'Menção ../ que não existe a partir da pasta do arquivo, resolvida a partir de um projeto aberto que a contém, como de um diretório de trabalho; escreva o caminho a partir do arquivo para não depender de onde o agente roda.',
  'Reference resolved by the only candidate, which lies in another project ({project}): the nearest folder with AGENTS.md or CLAUDE.md above it is neither that of the file nor above or below it. Check that it is the intended target, or write the path from the file.':
    'Referência resolvida pelo único candidato, que fica em outro projeto ({project}): a pasta mais próxima com AGENTS.md ou CLAUDE.md acima dele não é a do arquivo, nem uma acima ou abaixo dela. Confira se é o destino pretendido, ou escreva o caminho a partir do arquivo.',
  'Link without an extension resolved by the Markdown file of that name in the same place; write the extension so as not to depend on the reader adding it.':
    'Link sem extensão resolvido pelo arquivo Markdown com esse nome no mesmo lugar; escreva a extensão para não depender de o leitor acrescentá-la.',
  'Reference resolved by the only candidate under the folder of the source skill (homonyms outside it do not count); write the path from the file so as not to depend on the search by name.':
    'Referência resolvida pelo único candidato sob a pasta da skill de origem (homônimos fora dela não contam); escreva o caminho a partir do arquivo para não depender da busca por nome.',
  'Reference resolved by the only candidate in the inventory; write the full path so as not to depend on the search by name.':
    'Referência resolvida pelo único candidato no inventário; escreva o caminho completo para não depender da busca por nome.',
  'Reference resolved by the only file with that path suffix; write the path from the file or from the root so as not to depend on the search.':
    'Referência resolvida pelo único arquivo com esse sufixo de caminho; escreva o caminho a partir do arquivo ou da raiz para não depender da busca.',
  'Missing reference absorbed by the declared scope: counted as external to the package, not verified.':
    'Referência ausente absorvida pelo escopo declarado: contada como externa ao package, não verificada.',
  'Partial inventory or analysis: the absence of findings or of paths is not conclusive.':
    'Inventário ou análise parcial: ausência de achados ou de caminhos não é conclusiva.',
  'Different audit context ({differs}): suite or scope findings may change because of the context, not of the revision.':
    'Contexto de auditoria diferente ({differs}): achados de suíte ou de escopo podem mudar por causa do contexto, não da revisão.',
  '{note} Different effective scope (source before: {before}; after: {after}): part of the delta, resolved findings above all, may be an artifact of the scope declaration, not of the revision.':
    '{note} Escopo efetivo diferente (fonte antes: {before}; depois: {after}): parte do delta, sobretudo achados resolvidos, pode ser artefato da declaração de escopo, não da revisão.',
  '{note} Different harness conventions (another version of the tables, or conventions turned off on one side): starting points, unreachable files and the mass per harness may change because of the reader, not of the revision.':
    '{note} Convenções de harness diferentes (outra versão das tabelas, ou convenções desligadas de um lado): pontos de partida, arquivos sem caminho e a massa por harness podem mudar por causa do leitor, não da revisão.',
  '{note} Different project marks (the expected list of agent-architecture.json): the delta lists the findings whether a mark takes them or not; review the change of marks.':
    '{note} Marcações do projeto diferentes (a lista expected do agent-architecture.json): o delta lista os achados, com ou sem marcação que os cubra; revise a mudança das marcações.',
  'Partial or inconclusive audit in {sides}: missing findings do not prove resolution.':
    'Auditoria parcial ou inconclusiva em {sides}: achados ausentes não comprovam resolução.',
  '{before} and {after}': '{before} e {after}',
  // Saved scans
  'The saved scan was read by another version of the app: relations and observations may show as changed with no change in the files, because of the reading rules. The Files section compares the content and stays valid. To compare only scans of this version, use “Save current scan”.':
    'A leitura salva foi lida por outra versão do aplicativo: relações e observações podem aparecer como alteradas sem mudança nos arquivos, por causa das regras de leitura. A seção Arquivos compara o conteúdo e continua válida. Para comparar só leituras desta versão, use “Salvar a leitura atual”.',
  'The saved scans of {count} projects were read by another version of the app: relations and observations may show as changed with no change in the files, because of the reading rules. The Files section compares the content and stays valid. To compare only scans of this version, use “Save current scan”.':
    'As leituras salvas de {count} projetos foram lidas por outra versão do aplicativo: relações e observações podem aparecer como alteradas sem mudança nos arquivos, por causa das regras de leitura. A seção Arquivos compara o conteúdo e continua válida. Para comparar só leituras desta versão, use “Salvar a leitura atual”.',
  'More than {cap} observations in the saved scan and in the current scan: only the first {cap}, in audit order (most severe first), are kept. No observation is reported as new or as resolved; those that would be count as not compared.':
    'Mais de {cap} observações na leitura salva e na leitura atual: só as {cap} primeiras, na ordem da auditoria (mais graves primeiro), ficam guardadas. Nenhuma observação é dada como nova nem como resolvida; as que seriam contam como não comparadas.',
  'More than {cap} observations in the saved scan: only the first {cap}, in audit order (most severe first), are kept. No observation is reported as new; those that would be count as not compared.':
    'Mais de {cap} observações na leitura salva: só as {cap} primeiras, na ordem da auditoria (mais graves primeiro), ficam guardadas. Nenhuma observação é dada como nova; as que seriam contam como não comparadas.',
  'More than {cap} observations in the current scan: only the first {cap}, in audit order (most severe first), are kept. No observation is reported as resolved; those that would be count as not compared.':
    'Mais de {cap} observações na leitura atual: só as {cap} primeiras, na ordem da auditoria (mais graves primeiro), ficam guardadas. Nenhuma observação é dada como resolvida; as que seriam contam como não comparadas.',
  'the references folder of the state is not an ordinary directory (a symbolic link or a file)':
    'a pasta de referências do estado não é um diretório comum (link simbólico ou arquivo)',
  'there is a symbolic link in place of the saved file':
    'há um link simbólico no lugar do arquivo salvo',
  'the name of the saved file is not an ordinary file':
    'o nome do arquivo salvo não é um arquivo comum',
  'the saved file has more than one name (hard link)':
    'o arquivo salvo tem mais de um nome (hardlink)',
  'ceiling of {size} MiB compressed': 'teto de {size} MiB comprimidos',
  'ceiling of {size} MiB uncompressed': 'teto de {size} MiB descomprimidos',
  'file above the {cap}': 'arquivo acima do {cap}',
  'content above the {cap}': 'conteúdo acima do {cap}',
  'file corrupted or truncated': 'arquivo corrompido ou truncado',
  'incompatible format version': 'versão de formato incompatível',
  'the file belongs to another root': 'o arquivo pertence a outra raiz',
  'fields with invalid types or values': 'campos com tipos ou valores inválidos',
  'no permission': 'sem permissão',
  'disk full': 'disco cheio',
  'disk quota exceeded': 'cota de disco excedida',
  'read-only file system': 'sistema de arquivos somente leitura',
  'symbolic link in the path': 'link simbólico no caminho',
  'a file is in the place of a folder': 'um arquivo ocupa o lugar de uma pasta',
  'a folder is in the place of the file': 'uma pasta ocupa o lugar do arquivo',
  'input/output error': 'erro de entrada e saída',
  'system error {code}': 'erro do sistema {code}',
  'could not read the references folder ({cause})':
    'não foi possível ler a pasta de referências ({cause})',
  'could not read the saved file ({cause})': 'não foi possível ler o arquivo salvo ({cause})',
  'the saved scan could not be serialized': 'a leitura salva não pôde ser serializada',
  'saved scan above the {cap}': 'leitura salva acima do {cap}',
  'the saved scan would not pass validation when loaded ({reason})':
    'a leitura salva não passaria na validação ao carregar ({reason})',
  'failed to prepare the references folder ({cause})':
    'falha ao preparar a pasta de referências ({cause})',
  'write failure ({cause})': 'falha de gravação ({cause})',
  // Expected observations
  'An invalid mark of an expected observation in the saved state was ignored.':
    'Uma marcação de observação esperada inválida no estado salvo foi ignorada.',
  '{count} invalid marks of expected observations in the saved state were ignored.':
    '{count} marcações de observação esperada inválidas no estado salvo foram ignoradas.',
  'A mark of an expected observation above the ceiling of {limit} per project was left out; the most recent ones stayed.':
    'Uma marcação de observação esperada acima do teto de {limit} por projeto foi deixada de fora; ficaram as mais recentes.',
  '{count} marks of expected observations above the ceiling of {limit} per project were left out; the most recent ones stayed.':
    '{count} marcações de observação esperada acima do teto de {limit} por projeto foram deixadas de fora; ficaram as mais recentes.',
  'The path of a project with marks was in a non-canonical form (with a trailing slash, for example) and was normalized.':
    'O caminho de um projeto com marcações estava numa forma não canônica (por exemplo, com barra no fim) e foi normalizado.',
  'The paths of {count} projects with marks were in a non-canonical form (with a trailing slash, for example) and were normalized.':
    'Os caminhos de {count} projetos com marcações estavam numa forma não canônica (por exemplo, com barra no fim) e foram normalizados.',
  'Limit of {limit} marks in this project reached. Marks without a matching observation count too ({orphans} now) and can be removed in the Audit; remove marks before creating others.':
    'Limite de {limit} marcações neste projeto atingido. Marcações sem observação correspondente também contam ({orphans} agora) e podem ser removidas na Auditoria; remova marcações antes de criar outras.',
  'The project is not open: open the folder before marking observations.':
    'Projeto não está aberto: abra a pasta antes de marcar observações.',
  'Malformed observation key.': 'Chave de observação mal formada.',
  'The expected option must be a boolean.': 'A opção expected deve ser booleana.',
  'The reason must be a text of up to {max} characters.':
    'O motivo deve ser um texto de até {max} caracteres.',
  'The reason cannot have control characters or text direction marks; only line breaks are accepted.':
    'O motivo não pode ter caracteres de controle nem marcas de direção do texto; só quebras de linha são aceitas.',
  // Editing
  'The file system of this folder does not allow reserving it (flock), and without that two saves could overlap; editing is not available here. Nothing was saved.':
    'O sistema de arquivos desta pasta não permite reservá-la (flock), e sem isso duas gravações poderiam se sobrepor; a edição não está disponível aqui. Nada foi salvo.',
  'The folder of the document is reserved (flock) by another program or by another save. Try again. Nothing was saved.':
    'A pasta do documento está reservada (flock) por outro programa ou por outra gravação. Tente de novo. Nada foi salvo.',
  'The file was replaced, but it could not be confirmed that the file now in the place of the document is the one of this save. Read the file again and check the content before saving again.':
    'A troca foi feita, mas não foi possível confirmar que o arquivo que ficou no lugar do documento é o desta gravação. Releia o arquivo e confira o conteúdo antes de salvar de novo.',
  'The protection applies to you here in the app too. Taking off the list the entry that protects this project allows editing, and also creation and state of any program in that path.':
    'A proteção vale também para você aqui no aplicativo. Tirar da lista a entrada que protege este projeto libera a edição, e libera também criação e estado de qualquer programa nesse caminho.',
  'Editing cannot be turned on in the system root, the home folder or a folder above it: it would reach the documents and agent settings of every project. Open the project folder and turn editing on there.':
    'A edição não pode ser ligada na raiz do sistema, na pasta pessoal nem numa pasta acima dela: ela alcançaria os documentos e as configurações de agentes de todos os projetos. Abra a pasta do projeto e ligue a edição nela.',
  'The folder at this path is not the same as when editing was turned on in it. If this is the right project, turn editing on again.':
    'A pasta neste caminho não é a mesma de quando a edição foi ligada nela. Se este for o projeto certo, ligue a edição de novo.',
  'Editing was turned on in this folder when it was an open project. It is now read as a folder outside the projects, which needs its own permission: turn editing on again.':
    'A edição foi ligada nesta pasta quando ela era um projeto aberto. Agora ela é lida como uma pasta fora dos projetos, que pede permissão própria: ligue a edição de novo.',
  'Editing was turned on in this folder when it was read as a folder outside the projects. It is now an open project, which needs its own permission: turn editing on again.':
    'A edição foi ligada nesta pasta quando ela era lida como uma pasta fora dos projetos. Agora ela é um projeto aberto, que pede permissão própria: ligue a edição de novo.',
  'Editing is not on in {folder}, the folder outside the projects that holds this file.':
    'A edição não está ligada em {folder}, a pasta fora dos projetos que contém este arquivo.',
  '{protected} Editing respects that list too.': '{protected} A edição também respeita essa lista.',
  'The text sent cannot be saved.': 'O texto enviado não pode ser salvo.',
  'save the file': 'salvar o arquivo',
  'No permission to {action}. Nothing was saved.': 'Sem permissão para {action}. Nada foi salvo.',
  'Could not {action} ({cause}). Nothing was saved.':
    'Não foi possível {action} ({cause}). Nada foi salvo.',
  'The project is not open. Rescan the projects.':
    'O projeto informado não está aberto. Releia os projetos.',
  'The file is in a folder this project does not read.':
    'O arquivo está numa pasta que este projeto não lê.',
  'A file named {file} is never editable by the app, in any folder.':
    'Um arquivo chamado {file} nunca é editável pelo aplicativo, em nenhuma pasta.',
  'The app edits only Markdown documents (.md, .markdown and .mdc) and these JSON files: {names}.':
    'O aplicativo edita só documentos Markdown (.md, .markdown e .mdc) e estes arquivos JSON: {names}.',
  'The text is not valid JSON: line {line}, column {column}. Nothing was saved.':
    'O texto não é JSON válido: linha {line}, coluna {column}. Nada foi salvo.',
  'The base hash sent is invalid.': 'O hash de base enviado é inválido.',
  'The text sent must be text with \\n line breaks and without a null byte.':
    'O texto enviado precisa ser texto com quebras \\n e sem byte nulo.',
  'The text sent has a character that does not exist in UTF-8.':
    'O texto enviado tem um caractere que não existe em UTF-8.',
  'Could not consult the protected entry {entry}. Editing stays refused until it exists again or leaves the list.':
    'Não foi possível consultar a entrada protegida {entry}. A edição fica recusada até ela voltar a existir ou sair da lista.',
  'Could not consult the protected entry {entry}, from {source}. Editing stays refused until it exists again or leaves the list.':
    'Não foi possível consultar a entrada protegida {entry}, de {source}. A edição fica recusada até ela voltar a existir ou sair da lista.',
  'Could not consult the protected entry {entry}, from {source}: the form {form}, which the comparison also uses, does not exist or cannot be consulted. Editing stays refused until the entry is fixed or leaves the list.':
    'Não foi possível consultar a entrada protegida {entry}, de {source}: a forma {form}, que a comparação também usa, não existe ou não pode ser consultada. A edição fica recusada até a entrada ser corrigida ou sair da lista.',
  '{problem} Editing stays refused until the configuration is fixed.':
    '{problem} A edição fica recusada até a configuração ser corrigida.',
  'Could not consult the state directory of the app.':
    'Não foi possível consultar o diretório de estado do aplicativo.',
  'No permission to enter a folder of the path of the file.':
    'Sem permissão para entrar numa pasta do caminho do arquivo.',
  'No permission to open the file: read permission on it or access to its folder is missing.':
    'Sem permissão para abrir o arquivo: falta permissão de leitura nele ou de acesso à pasta dele.',
  'read the extended attributes of the file': 'ler os atributos estendidos do arquivo',
  'Could not read the file ({cause}).': 'Não foi possível ler o arquivo ({cause}).',
  'check the file': 'conferir o arquivo',
  'reserve the folder of the document': 'reservar a pasta do documento',
  'The text sent starts with a BOM (U+FEFF); the text always goes without it, and the BOM of the file is the one on disk.':
    'O texto enviado começa com um BOM (U+FEFF); o texto vai sempre sem ele, e o BOM do arquivo é o que está no disco.',
  'No write permission in the folder of the document. Nothing was saved.':
    'Sem permissão de escrita na pasta do documento. Nada foi salvo.',
  'Could not confirm whether the file was replaced ({cause}). Read the file again before saving again. The temporary file of this save was named {temporary}; if it is still in the folder, it was not deleted.':
    'Não foi possível confirmar se o arquivo foi trocado ({cause}). Releia o arquivo antes de salvar de novo. O temporário desta gravação se chamava {temporary}; se ele ainda estiver na pasta, não foi apagado.',
  '{refusal} The temporary file {temporary} was left in the folder of the document, with the new text; it can be deleted.':
    '{refusal} Sobrou na pasta do documento o arquivo temporário {temporary}, com o texto novo; ele pode ser apagado.',
  'keep the mode and the attributes of the file': 'manter o modo e os atributos do arquivo',
  'The system did not keep the mode or the extended attributes of the file. Nothing was saved.':
    'O sistema não manteve o modo ou os atributos estendidos do arquivo. Nada foi salvo.',
  'The folder of this project no longer exists at this path. Rescan the projects.':
    'A pasta deste projeto não existe mais neste caminho. Releia os projetos.',
  'This file belongs to the open project {root}, which does not have editing on; editing turned on in {outer} does not apply to a project opened inside it.':
    'Este arquivo é do projeto aberto {root}, que não tem a edição ligada; a edição ligada em {outer} não vale para um projeto aberto dentro dele.',
  // Protected paths
  'This path is protected by {environment} or by {file}.':
    'Este caminho está protegido por {environment} ou por {file}.',
  'a control or invisible character (U+{code})': 'caractere de controle ou invisível (U+{code})',
  'the character {character} (quotes, glob or backslash)':
    'o caractere {character} (aspas, glob ou barra invertida)',
  'the character {character} (two paths on the same line?)':
    'o caractere {character} (dois caminhos na mesma linha?)',
  'a # after a space (a comment only on a line of its own)':
    'um # após espaço (comentário só em linha própria)',
  '{origin} has a ~ that could not be expanded.': '{origin} tem um ~ que não pôde ser expandido.',
  '{origin} takes only absolute paths; fix the relative entry (likely cause: {hint}).':
    '{origin} aceita somente caminhos absolutos; corrija a entrada relativa (provável causa: {hint}).',
  '{origin} takes only absolute paths; fix the relative entry.':
    '{origin} aceita somente caminhos absolutos; corrija a entrada relativa.',
  '{origin}: the path {entry} does not exist; likely cause: {hint}. Fix the line or comment it out with # at the start.':
    '{origin}: o caminho {entry} não existe; provável causa: {hint}. Corrija a linha ou comente-a com # no começo.',
  '{origin}: the path {entry} does not exist. Fix the line or comment it out with # at the start.':
    '{origin}: o caminho {entry} não existe. Corrija a linha ou comente-a com # no começo.',
  'Could not read {origin}: the link is broken.':
    'Não foi possível ler {origin}: o link está quebrado.',
  'Could not read {origin}: {cause}.': 'Não foi possível ler {origin}: {cause}.',
  '{origin} must be a regular text file (not a directory, FIFO or device).':
    '{origin} precisa ser um arquivo de texto regular (não diretório, FIFO ou dispositivo).',
  '{origin} is too large to be read (limit of 1 MiB).':
    '{origin} é grande demais para ser lido (limite de 1 MiB).',
  '{origin} is not valid UTF-8 text.': '{origin} não é um texto UTF-8 válido.',
  'Could not determine the default state directory.':
    'Não foi possível determinar o diretório de estado padrão.',
  '{source} (entry {number})': '{source} (entrada {number})',
  '{file} ({path}, line {number})': '{file} ({path}, linha {number})',
  // Workspace
  'the directory does not exist': 'o diretório não existe',
  'write failure': 'falha de gravação',
  'Could not write to the state directory of the app ({directory}): {reason}.':
    'Não foi possível gravar no diretório de estado do aplicativo ({directory}): {reason}.',
  'An invalid editing permission in the saved state was ignored.':
    'Uma permissão de edição inválida no estado salvo foi ignorada.',
  '{count} invalid editing permissions in the saved state were ignored.':
    '{count} permissões de edição inválidas no estado salvo foram ignoradas.',
  'Could not parse the saved state.': 'Não foi possível interpretar o estado salvo.',
  'Invalid saved state; no folder was restored.':
    'Estado salvo inválido; nenhum projeto foi restaurado.',
  'Invalid saved list of folders.': 'Lista de projetos salva inválida.',
  'Invalid saved path ignored.': 'Caminho salvo inválido ignorado.',
  'Give a valid folder path.': 'Informe um caminho de pasta válido.',
  'Invalid folder path.': 'Caminho de pasta inválido.',
  'Folder unavailable: {path}': 'Pasta indisponível: {path}',
  'Limit of {max} open folders; project kept in the list: {path}':
    'Limite de {max} diretórios abertos; projeto preservado na lista: {path}',
  'The app state cannot be kept here. {reason}':
    'O estado do aplicativo não pode ficar aqui. {reason}',
  'Give the path of a project.': 'Informe o caminho de um projeto.',
  'The last update of this saved scan was not written to the state directory of the app ({directory}): {reason}. The comparison uses the scan saved before it; this warning leaves when a scan is saved again.':
    'A última atualização desta leitura salva não foi gravada no diretório de estado do aplicativo ({directory}): {reason}. A comparação usa a leitura salva antes dela; este aviso sai quando uma leitura for salva de novo.',
  'reason recorded by an earlier version of the app':
    'motivo registrado por uma versão anterior do aplicativo',
  'Saved scan ignored: {reason}. This scan was saved in its place.':
    'Leitura salva ignorada: {reason}. Esta leitura foi salva no lugar dela.',
  'the state directory is inside an open folder, where the app does not write':
    'o diretório de estado fica dentro de uma pasta aberta, onde o aplicativo não grava',
  'Saved scan not written to the state directory of the app ({directory}): {reason}. It holds only until the server restarts.':
    'Leitura salva não gravada no diretório de estado do aplicativo ({directory}): {reason}. Ela vale só até reiniciar o servidor.',
  '{warning} Afterwards, the comparison goes back to the scan saved before, with a warning.':
    '{warning} Depois, a comparação volta à leitura salva antes, com um aviso.',
  '{warning} Afterwards, the comparison goes back to the scan saved before, without a warning: the reason could not be kept in the app state.':
    '{warning} Depois, a comparação volta à leitura salva antes, sem aviso: o motivo não pôde ser guardado no estado do aplicativo.',
  'Open a folder before saving the scan.': 'Abra um projeto antes de salvar a leitura.',
  'The option to replace the project must be a boolean.':
    'A opção de trocar de projeto deve ser booleana.',
  'The option to erase the notes must be a boolean.':
    'A opção de apagar as anotações deve ser booleana.',
  'The option to close the project must be a boolean.':
    'A opção de fechar o projeto deve ser booleana.',
  'Close the project before removing it from the saved list.':
    'Feche o projeto antes de removê-lo da lista de salvos.',
  'Project forgotten, but its saved scan was not deleted from the state directory of the app ({directory}: {reason}): {path}':
    'Projeto esquecido, mas a leitura salva dele não foi apagada do diretório de estado do aplicativo ({directory}: {reason}): {path}',
  'Give the ordered list of the paths of the open roots.':
    'Informe a lista ordenada dos caminhos das raízes abertas.',
  'Invalid root path (use the absolute path of an open root): {path}':
    'Caminho de raiz inválido (use o caminho absoluto de uma raiz aberta): {path}',
  'The new order repeats a root.': 'A nova ordem repete uma raiz.',
  'The new order names a folder that is not open: {path}':
    'A nova ordem cita uma pasta que não está aberta: {path}',
  'The new order leaves out an open root: {path}': 'A nova ordem omite uma raiz aberta: {path}',
  'File outside the workspace.': 'Arquivo fora do workspace.',
  'A note must have up to 20,000 characters.': 'Anotação deve ter até 20.000 caracteres.',
  'Observation not found in the current scan of this project. Rescan the projects and try again.':
    'Observação não encontrada na leitura atual deste projeto. Releia os projetos e tente de novo.',
  'This item is not an available local file.': 'Este elemento não é um arquivo local disponível.',
  'Outside the open projects, only the text of Markdown files is shown.':
    'Fora dos projetos abertos, só o texto dos arquivos Markdown é mostrado.',
  'Target changed or outside the workspace. Rescan the folder.':
    'Destino alterado ou fora do workspace. Releia a pasta.',
  'Binary file. The preview is available for text files.':
    'Arquivo binário. A prévia está disponível para arquivos de texto.',
  'entry file': 'arquivo de entrada',
  'manifest': 'manifesto',
  'Description of {name}: it must be text.': 'Descrição de {name}: deve ser texto.',
  'Description of {name}: use up to {max} characters.':
    'Descrição de {name}: use até {max} caracteres.',
  'Description of {name}: use a single line, without control characters.':
    'Descrição de {name}: use uma linha só, sem caracteres de controle.',
  'Description of {name}: do not use backticks, brackets, @ or the signs < and >.':
    'Descrição de {name}: não use crase, colchetes, @ nem os sinais < e >.',
  'Description of {name}: do not write a file path; to link to another file, create a relation.':
    'Descrição de {name}: não escreva caminho de arquivo; para ligar a outro arquivo, crie uma relação.',
  'JSON object expected.': 'Objeto JSON esperado.',
  'Folder name: use letters, numbers, hyphen or underscore (up to 80 characters).':
    'Nome da pasta: use letras, números, hífen ou sublinhado (até 80 caracteres).',
  'Invalid language of the starting text: use "en" or "pt".':
    'Idioma do texto inicial inválido: use "en" ou "pt".',
  'Create 1 to 40 primitive nodes.': 'Crie de 1 a 40 nós primitivos.',
  'Invalid node.': 'Nó inválido.',
  'Each node needs a unique, simple name and a valid type.':
    'Cada nó precisa de um nome único e simples e um tipo válido.',
  'Node name {name}: reserved, because the file {name}.md would be read as {kind}.':
    'Nome do nó {name}: reservado, porque o arquivo {name}.md seria lido como {kind}.',
  'Use up to 200 relations.': 'Use até 200 relações.',
  'Relations must connect existing nodes.': 'As relações devem conectar nós existentes.',
  'Invalid relation type.': 'Tipo de relação inválido.',
  'The parent folder does not exist.': 'A pasta pai não existe.',
  'The target changed during creation.': 'O destino mudou durante a criação.',
  'The target stopped being empty during creation.':
    'O destino deixou de estar vazio durante a criação.',
  'The parent folder changed during creation.': 'A pasta pai mudou durante a criação.',
  // Context
  'The order is the documented one, seen in one tree only; where the auto memory falls against the rules and CLAUDE.local.md was not observed.':
    'A ordem é a documentada, vista numa árvore só; não foi observado onde a memória automática fica em relação às regras e ao CLAUDE.local.md.',
  'AGENTS.md comes in through a built-in plugin, which may be turned off.':
    'O AGENTS.md entra por um plugin embutido, que pode estar desligado.',
  'The session environment (CLAUDE_CODE_DISABLE_AUTO_MEMORY, CLAUDE_CODE_DISABLE_CLAUDE_MDS) is not seen.':
    'O ambiente da sessão (CLAUDE_CODE_DISABLE_AUTO_MEMORY, CLAUDE_CODE_DISABLE_CLAUDE_MDS) não é visto.',
  'Command-line flags (--add-dir, --settings, --plugin-dir, --setting-sources) are not seen.':
    'As flags de linha de comando (--add-dir, --settings, --plugin-dir, --setting-sources) não são vistas.',
  "The project's MCP servers (.mcp.json) are read; those in ~/.claude.json, the user's and each project's local ones, are not.":
    'Os servidores MCP do projeto (.mcp.json) são lidos; os do ~/.claude.json, os pessoais e os locais de cada projeto, não.',
  'What the enabled plugins bring (skills, subagents, hooks, MCP servers) is not read.':
    'O que os plugins ligados trazem (skills, subagentes, hooks, servidores MCP) não é lido.',
  'The skill listing exists only while the Skill tool is on.':
    'A lista de skills só existe enquanto a ferramenta Skill está ligada.',
  'Profiles and -c overrides are not seen.': 'Perfis e substituições por -c não são vistos.',
  'The system skills (skills/.system) are left out.':
    'As skills de sistema (skills/.system) ficam de fora.',
  'No source gives the order of the start files.':
    'Nenhuma fonte dá a ordem dos arquivos do início.',
  'User Rules and Team Rules live in the account.': 'As User Rules e as Team Rules ficam na conta.',
  'Nested CLAUDE.md, CLAUDE.local.md and .claude/rules are not documented for the editor.':
    'CLAUDE.md aninhado, CLAUDE.local.md e .claude/rules não estão documentados para o editor.',
  'No memory on disk is documented.': 'Nenhuma memória em disco está documentada.',
  "Cursor runs Claude Code's hooks only while Settings → Agents → Third-Party Imports is on, as it is by default; whether it reads the other files of Claude Code and Codex without it is not documented.":
    'O Cursor só roda os hooks do Claude Code com Settings → Agents → Third-Party Imports ligado, como vem por padrão; não está documentado se ele lê os outros arquivos do Claude Code e do Codex sem essa opção.',
  'This view follows the App and the CLI. For the IDE, the documentation names fewer global rules: ~/.gemini/AGENTS.md, ~/.gemini/GEMINI.md and ~/.gemini/config/rules.':
    'Esta vista segue o App e a CLI. Para a IDE, a documentação cita menos regras globais: ~/.gemini/AGENTS.md, ~/.gemini/GEMINI.md e ~/.gemini/config/rules.',
  'Knowledge items are neither claimed present nor absent.':
    'Os knowledge items não são dados como presentes nem como ausentes.',
  'Tokens are not counted, so the 20,000-token budget is not applied.':
    'Os tokens não são contados, então o orçamento de 20.000 tokens não é aplicado.',
  'Includes written @[label](path) are not expanded.':
    'Os includes escritos como @[rótulo](caminho) não são expandidos.',
  'The repository root is a linked worktree: the harness also reads these names in the main checkout (settings.local.json; skills, agents and commands when the worktree has no .claude/skills), which is not read.':
    'A raiz do repositório é um worktree ligado: o harness também lê estes nomes no checkout principal (settings.local.json; skills, agentes e comandos quando o worktree não tem .claude/skills), que não é lido.',
  'The user settings of the harness are not read here: each counts as its default.':
    'As configurações de usuário não são lidas aqui: cada uma vale o seu padrão.',
  'A config.toml sets project_root_markers to other than [".git"]: where the chain starts is not known.':
    'Um config.toml define project_root_markers com outro valor que não [".git"]: não se sabe onde a cadeia começa.',
  'The frontmatter of these rules is a case the documentation leaves out, or one the reader could not read: how they load is not known.':
    'O frontmatter destas regras é um caso que a documentação não cobre, ou um que o leitor não conseguiu ler: não se sabe como elas carregam.',
  'Whether the harness reads these files from a folder above the opened one is not documented.':
    'Não está documentado se o harness lê estes arquivos de uma pasta acima da pasta aberta.',
  'Whether the harness reads these files from a folder below the opened one is not documented.':
    'Não está documentado se o harness lê estes arquivos de uma pasta abaixo da pasta aberta.',
  'These files have hooks whose output enters the context during the session (UserPromptSubmit at each prompt): the app does not see it.':
    'Estes arquivos têm hooks cuja saída entra no contexto durante a sessão (UserPromptSubmit a cada prompt): o app não a vê.',
  'Whether the harness reads these files outside the repository root, where its documentation places them, is not documented.':
    'Não está documentado se o harness lê estes arquivos fora da raiz do repositório, onde a documentação os põe.',
  'The path of the project is too long for its memory folder to be named: past 200 characters the harness adds a hash that is not reproduced. The memory was not read.':
    'O caminho do projeto é longo demais para dar o nome da pasta de memória dele: acima de 200 caracteres o harness acrescenta um hash que não é reproduzido. A memória não foi lida.',
  'The repository is a linked worktree whose main checkout could not be verified: the memory of the main checkout was not read.':
    'O repositório é um worktree ligado, e o checkout principal dele não pôde ser conferido: a memória do checkout principal não foi lida.',
  'The home folder has a .git and is never taken as a repository: what the harness reads from the repository root is not known.':
    'A pasta pessoal tem um .git e nunca é tratada como repositório: não se sabe o que o harness lê a partir da raiz do repositório.',
  'The home folder, or a folder above it, has files the harness reads. They are listed by name only, never read.':
    'A pasta pessoal, ou uma pasta acima dela, tem arquivos que o harness lê. Eles aparecem só pelo nome e nunca são lidos.',
  'A folder outside the project has more files than are listed: some may be missing here.':
    'Uma pasta de fora do projeto tem mais arquivos do que os listados: pode faltar algum aqui.',
  'A folder outside the project was not read ({reason}).':
    'Uma pasta de fora do projeto não foi lida ({reason}).',
  'A config.toml of Codex was not fully understood: what depends on the keys left out is not known.':
    'Um config.toml do Codex não foi entendido por inteiro: não se sabe o que depende das chaves que ficaram de fora.',
  'Whether claudeMdExcludes leaves it out is not known.':
    'Não se sabe se o claudeMdExcludes o deixa de fora.',
  'Its frontmatter was not read: whether it sets paths is not known.':
    'O frontmatter não foi lido: não se sabe se ele define paths.',
  'Whether a CLAUDE.md of the chain or the instructionFiles setting leaves it out is not known.':
    'Não se sabe se um CLAUDE.md da cadeia ou a opção instructionFiles o deixa de fora.',
  'Whether the memory is on is not known.': 'Não se sabe se a memória está ligada.',
  'Whether outputStyle selects it is not known.': 'Não se sabe se o outputStyle o seleciona.',
  'Whether its frontmatter turns off invocation by the model is not known.':
    'Não se sabe se o frontmatter desliga a invocação pelo modelo.',
  'Whether its frontmatter has a name and a description is not known.':
    'Não se sabe se o frontmatter tem name e description.',
  'Whether its frontmatter has a description is not known.':
    'Não se sabe se o frontmatter tem description.',
  'Whether another file takes the same name is not known.':
    'Não se sabe se outro arquivo tem o mesmo nome.',
  'Whether its text is empty is not known.': 'Não se sabe se o texto dele está vazio.',
  'Whether the project is marked untrusted is not known.':
    'Não se sabe se o projeto está marcado como não confiável.',
  'Whether the project is trusted is not known.': 'Não se sabe se o projeto é confiável.',
  'Its frontmatter was not read: how the rule applies is not known.':
    'O frontmatter não foi lido: não se sabe como a regra se aplica.',
  'Its trigger was not read: how the rule applies is not known.':
    'O trigger não foi lido: não se sabe como a regra se aplica.',
  'It applies only while working in its folder.': 'Só vale enquanto se trabalha na pasta dele.',
  'Only with Third-Party Imports on, as it is by default.':
    'Só vale com Third-Party Imports ligado, como vem por padrão.',
  'Only if the workspace is trusted.': 'Só vale se o workspace for confiável.',
  'Only in the App, not in the CLI.': 'Só vale no App, não na CLI.',
  'Only in the CLI, not in the App.': 'Só vale na CLI, não no App.',
  'It comes in only after a one-time approval of the import.':
    'Entra só depois de uma aprovação única do import.',
  'Which memory a session in this folder reads is not known.':
    'Não se sabe qual memória uma sessão nesta pasta lê.',
  'MEMORY.md cites it on a line that a cut in bytes may leave out.':
    'O MEMORY.md o cita numa linha que um corte em bytes pode deixar de fora.',
  'Whether the harness reads it from a folder above the opened one is not documented.':
    'Não está documentado se o harness o lê de uma pasta acima da aberta.',
  'Whether the harness reads it from a folder below the opened one is not documented.':
    'Não está documentado se o harness o lê de uma pasta abaixo da aberta.',
  'Whether the harness reads it outside the repository root is not documented.':
    'Não está documentado se o harness o lê fora da raiz do repositório.',
  'Its frontmatter is a case the documentation leaves out, or could not be read: how the rule loads is not known.':
    'O frontmatter é um caso que a documentação não cobre, ou não pôde ser lido: não se sabe como a regra carrega.',
  'The output of its hooks enters the context during the session and is not seen.':
    'A saída dos hooks dele entra no contexto durante a sessão e não é vista.',
  'Only the name is seen.': 'Só o nome é visto.',
  'Some keys of this file were not understood.':
    'Algumas chaves deste arquivo não foram entendidas.',
  'This file could not be read.': 'Este arquivo não pôde ser lido.',
  'Read by the App and the CLI; the documentation of the IDE does not name it.':
    'Lido pelo App e pela CLI; a documentação da IDE não o cita.',
  'Unknown harness: {harness}': 'Harness desconhecido: {harness}',
  'The harness conventions are turned off in this scan.':
    'As convenções dos harnesses estão desligadas nesta leitura.',
  'Not a folder of an open project: {path}': 'Não é uma pasta de um projeto aberto: {path}',
  // API
  'The path given does not exist.': 'O caminho informado não existe.',
  'A file or folder with that name already exists. Choose another name.':
    'Já existe um arquivo ou pasta com esse nome. Escolha outro nome.',
  'No permission to access the path given.': 'Sem permissão para acessar o caminho informado.',
  'The path given is not a folder (or goes through a file).':
    'O caminho informado não é uma pasta (ou passa por um arquivo).',
  'There is no free space on the disk.': 'Não há espaço livre no disco.',
  'The file system is read-only.': 'O sistema de arquivos é somente leitura.',
  'A name of the path, or the whole path, is too long.':
    'Um nome do caminho, ou o caminho inteiro, é longo demais.',
  'The path goes through a loop of symbolic links (or through a link that cannot be followed).':
    'O caminho passa por um laço de links simbólicos (ou por um link que não pode ser seguido).',
  'The operation could not be completed. The technical detail was recorded in the server log.':
    'Não foi possível concluir a operação. O detalhe técnico foi registrado no log do servidor.',
  'Connection refused: the program that connected belongs to another system user.':
    'Conexão recusada: o programa que conectou pertence a outro usuário do sistema.',
  'Connection refused: it could not be confirmed that the program that connected belongs to the same system user.':
    'Conexão recusada: não foi possível confirmar que o programa que conectou pertence ao mesmo usuário do sistema.',
  'Required field missing: {field}.': 'Campo obrigatório ausente: {field}.',
  'Invalid request: a field has an unexpected type or format.':
    'Requisição inválida: um campo tem tipo ou formato inesperado.',
  'Internal failure of the reader ({kind}); the scan was not completed. The folder was not changed; reopen the app and, if it persists, report the error.':
    'Falha interna do leitor ({kind}); a leitura não foi concluída. A pasta não foi alterada; reabra o aplicativo e, se persistir, relate o erro.',
  'Unauthorized origin.': 'Origem não autorizada.',
  'Give a folder.': 'Informe uma pasta.',
  'Route not found.': 'Rota não encontrada.',
  'Invalid path.': 'Caminho inválido.',
  'Invalid Content-Length header.': 'Cabeçalho Content-Length inválido.',
  'Invalid or too large JSON request.': 'Requisição JSON inválida ou muito grande.',
  'The request body is not UTF-8.': 'O corpo da requisição não está em UTF-8.',
  'The JSON request exceeded the depth limit.': 'Requisição JSON excedeu o limite de profundidade.',
  'The request body is not valid JSON.': 'O corpo da requisição não é um JSON válido.',
  'The option to include conventions must be a boolean.':
    'A opção de incluir convenções deve ser booleana.',
  'Close a folder before creating another (limit of {max}).':
    'Feche um projeto antes de criar outro (limite de {max}).',
  'Folder created at {path}, but the project could not be opened or saved. The files were kept. Use “Add folder” to open that path after solving the error: {error}':
    'Diretório criado em {path}, mas não foi possível abrir ou salvar o projeto. Os arquivos foram preservados. Use “Adicionar diretório” para abrir esse caminho após resolver o erro: {error}',
  'Its matcher is a regular expression, which the app does not evaluate.':
    'O matcher é uma expressão regular, que o app não avalia.',
  'The scope declaration of the project changed since the saved scan: relations and observations may change because of it, with no change in the files. Files in a folder it leaves out in one of the scans are not compared.':
    'A declaração de escopo do projeto mudou desde a leitura salva: relações e observações podem mudar por causa dela, sem mudança nos arquivos. Os arquivos de uma pasta que ela deixa de fora em uma das leituras não são comparados.',
  'It is in a folder the scope declaration leaves out: its size and its imports are not known.':
    'Está numa pasta que a declaração de escopo deixa de fora: o tamanho e os imports dele não são conhecidos.',
  'These files are imported from a folder the scope declaration leaves out (scope.exclude): they were not read, so their size and their own imports are not known.':
    'Estes arquivos são importados de uma pasta que a declaração de escopo deixa de fora (scope.exclude): não foram lidos, então o tamanho e os imports deles não são conhecidos.',
  'The scan of {path} failed ({kind}); the project was not opened.':
    'A leitura de {path} falhou ({kind}); o projeto não foi aberto.',
  'Limit of {max} observations on references without a relation reached: observations beyond it left out of the scan: {omitted}.':
    'Limite de {max} observações sobre referências sem relação atingido: {omitted} observação(ões) além dele ficaram fora da leitura.',
};
