import { router, useLocalSearchParams } from 'expo-router';
import { useMemo, useRef, useState } from 'react';
import {
    ActivityIndicator,
    Alert,
    KeyboardAvoidingView,
    Platform,
    Pressable,
    ScrollView,
    StyleSheet,
    Text,
    TextInput,
    type TextInputSelectionChangeEvent,
    View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { AppIcon, type AppIconName } from '@/components/AppIcon';
import { MarkdownPreview } from '@/lib/MarkdownPreview';
import { selectionHaptic, successHaptic } from '@/lib/haptics';
import { useDeleteNote, useNote, useUpdateNote } from '@/lib/notes';
import { useTheme } from '@/lib/theme';
import { useAutosave } from '@/lib/useAutosave';
import type { Note, NoteDraft } from '@/types';
import React from 'react';

type EditorMode = 'edit' | 'preview';
type MarkdownTool =
  | {
    label: string;
    icon: AppIconName;
    kind: 'wrap';
    before: string;
    after: string;
    placeholder: string;
  }
  | {
    label: string;
    icon: AppIconName;
    kind: 'line';
    prefix: (lineNumber: number) => string;
    placeholder: string;
    display?: string;
  }
  | {
    label: string;
    icon: AppIconName;
    kind: 'block';
    before: string;
    after: string;
    placeholder: string;
  }
  | {
    label: string;
    icon: AppIconName;
    kind: 'snippet';
    snippet: string;
  };

function NoteEditor({ id, note }: { id: string; note: Note }) {
  const { colors } = useTheme();
  const updateNote = useUpdateNote(id);
  const deleteNote = useDeleteNote();
  const [title, setTitle] = useState(note.title);
  const [content, setContent] = useState(note.content);
  const [tags, setTags] = useState(note.tags);
  const [tagInput, setTagInput] = useState('');
  const [mode, setMode] = useState<EditorMode>('preview');
  const [selection, setSelection] = useState({ start: 0, end: 0 });
  const addingTags = useRef(false);

  const draft = useMemo<NoteDraft>(() => ({ title, content }), [content, title]);
  const autosave = useAutosave(
    draft,
    (nextDraft) => updateNote.mutateAsync(nextDraft),
  );

  const confirmDelete = () => {
    Alert.alert('Delete note?', 'This note will be permanently deleted.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: () => {
          void (async () => {
            await autosave.cancel();
            await deleteNote.mutateAsync(id);
            await successHaptic();
            router.replace('/(app)');
          })().catch((error: unknown) => {
            const message = error instanceof Error ? error.message : 'Could not delete the note.';
            Alert.alert('Delete failed', message);
          });
        },
      },
    ]);
  };

  const saveTags = async (nextTags: string[]) => {
    const normalizedTags = [...new Set(nextTags.map((tag) => tag.trim()).filter(Boolean))];
    if (normalizedTags.length > 20 || normalizedTags.some((tag) => tag.length > 30)) {
      Alert.alert('Invalid tags', 'Use up to 20 tags, each no longer than 30 characters.');
      return false;
    }

    if (normalizedTags.length === tags.length && normalizedTags.every((tag, index) => tag === tags[index])) {
      return true;
    }

    try {
      await updateNote.mutateAsync({ tags: normalizedTags });
      setTags(normalizedTags);
      return true;
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Could not save tags.';
      Alert.alert('Tags not saved', message);
      return false;
    }
  };

  const addTags = async () => {
    if (addingTags.current) return;
    const additions = tagInput.split(',').map((tag) => tag.trim()).filter(Boolean);
    if (additions.length === 0) return;

    addingTags.current = true;
    try {
      if (await saveTags([...tags, ...additions])) {
        setTagInput('');
      }
    } finally {
      addingTags.current = false;
    }
  };

  const removeTag = async (tagToRemove: string) => {
    await saveTags(tags.filter((tag) => tag !== tagToRemove));
  };

  const toggleNoteFlag = async (field: 'isPinned' | 'isArchived') => {
    try {
      await updateNote.mutateAsync({ [field]: !note[field] });
      await selectionHaptic();
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Could not update this note.';
      Alert.alert('Update failed', message);
    }
  };

  const insertMarkdown = (tool: MarkdownTool) => {
    const start = selection.start;
    const end = selection.end;
    const selectedText = content.slice(start, end);
    let insertedText: string;
    let cursorOffset: number;

    if (tool.kind === 'snippet' || tool.kind === 'block') {
      const blockContent = tool.kind === 'snippet'
        ? tool.snippet
        : `${tool.before}${selectedText || tool.placeholder}${tool.after}`;
      const leadingLineBreak = start > 0 && content[start - 1] !== '\n' ? '\n' : '';
      const trailingLineBreak = end < content.length && content[end] !== '\n' ? '\n' : '';
      insertedText = `${leadingLineBreak}${blockContent}${trailingLineBreak}`;
      cursorOffset = leadingLineBreak.length + blockContent.length;
    } else if (tool.kind === 'line') {
      const lines = (selectedText || tool.placeholder).split('\n');
      insertedText = lines.map((line, index) => `${tool.prefix(index)}${line}`).join('\n');
      cursorOffset = insertedText.length;
    } else {
      const selectedOrPlaceholder = selectedText || tool.placeholder;
      insertedText = `${tool.before}${selectedOrPlaceholder}${tool.after}`;
      cursorOffset = tool.before.length + selectedOrPlaceholder.length + (selectedText ? tool.after.length : 0);
    }

    setContent(content.slice(0, start) + insertedText + content.slice(end));
    const cursor = start + cursorOffset;
    setSelection({ start: cursor, end: cursor });
  };

  const handleSelectionChange = (event: TextInputSelectionChangeEvent) => {
    setSelection(event.nativeEvent.selection);
  };

  const editorTools = [
    { label: 'Bold', icon: 'bold', kind: 'wrap', before: '**', after: '**', placeholder: 'bold' },
    { label: 'Italic', icon: 'italic', kind: 'wrap', before: '*', after: '*', placeholder: 'italic' },
    { label: 'Strikethrough', icon: 'strikethrough', kind: 'wrap', before: '~~', after: '~~', placeholder: 'text' },
    { label: 'Heading 1', icon: 'heading1', kind: 'line', prefix: () => '# ', placeholder: 'Heading', display: 'H1' },
    { label: 'Heading 2', icon: 'heading', kind: 'line', prefix: () => '## ', placeholder: 'Heading', display: 'H2' },
    { label: 'Heading 3', icon: 'heading3', kind: 'line', prefix: () => '### ', placeholder: 'Heading', display: 'H3' },
    { label: 'Bulleted list', icon: 'list', kind: 'line', prefix: () => '- ', placeholder: 'List item' },
    { label: 'Numbered list', icon: 'numberedList', kind: 'line', prefix: (index: number) => `${index + 1}. `, placeholder: 'List item' },
    { label: 'Task list', icon: 'checklist', kind: 'line', prefix: () => '- [ ] ', placeholder: 'Task' },
    { label: 'Code', icon: 'code', kind: 'wrap', before: '`', after: '`', placeholder: 'code' },
    { label: 'Fenced code block', icon: 'codeblock', kind: 'block', before: '```\n', after: '\n```', placeholder: 'code' },
    { label: 'Link', icon: 'link', kind: 'wrap', before: '[', after: '](https://example.com)', placeholder: 'link text' },
    { label: 'Table', icon: 'table', kind: 'snippet', snippet: '| Column 1 | Column 2 |\n| --- | --- |\n| Cell 1 | Cell 2 |' },
    { label: 'Horizontal rule', icon: 'horizontalRule', kind: 'snippet', snippet: '---' },
  ] satisfies MarkdownTool[];

  const statusText = {
    saved: 'Saved',
    saving: 'Saving...',
    unsaved: 'Unsaved',
    error: 'Save failed',
  }[autosave.status];

  return (
    <SafeAreaView style={[styles.safeArea, { backgroundColor: colors.background }]}>
      <KeyboardAvoidingView
        style={[styles.container, { backgroundColor: colors.background }]}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        keyboardVerticalOffset={Platform.OS === 'ios' ? 8 : 0}
      >
        <View style={[styles.toolbar, { borderBottomColor: colors.border }]}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Back to notes"
            onPress={() => router.back()}
            hitSlop={8}
            style={styles.toolbarIconButton}
          >
            <AppIcon name="back" color={colors.secondaryText} size={22} />
          </Pressable>
          <View style={[styles.saveBadge, { backgroundColor: colors.chip }]}>
            <AppIcon
              name={autosave.status === 'saved' ? 'check' : 'refresh'}
              color={autosave.status === 'error' ? colors.danger : colors.accent}
              size={17}
            />
            <Text
              accessibilityLabel={statusText}
              numberOfLines={1}
              style={[styles.saveStatus, { color: autosave.status === 'error' ? colors.danger : colors.secondaryText }]}
            >
              {statusText}
            </Text>
          </View>
          <View style={styles.toolbarActions}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={note.isPinned ? 'Unpin note' : 'Pin note'}
              accessibilityState={{ selected: note.isPinned }}
              onPress={() => void toggleNoteFlag('isPinned')}
              disabled={updateNote.isPending}
              style={[styles.toolbarIconButton, note.isPinned && { backgroundColor: colors.pinBackground }]}
            >
              <AppIcon name={note.isPinned ? 'unpin' : 'pin'} color={note.isPinned ? colors.pinText : colors.secondaryText} size={19} />
            </Pressable>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={note.isArchived ? 'Unarchive note' : 'Archive note'}
              accessibilityState={{ selected: note.isArchived }}
              onPress={() => void toggleNoteFlag('isArchived')}
              disabled={updateNote.isPending}
              style={[styles.toolbarIconButton, note.isArchived && { backgroundColor: colors.archiveBackground }]}
            >
              <AppIcon name={note.isArchived ? 'unarchive' : 'archive'} color={colors.secondaryText} size={19} />
            </Pressable>
            <View style={[styles.toolbarDivider, { backgroundColor: colors.border }]} />
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Delete note"
              onPress={confirmDelete}
              hitSlop={4}
              style={styles.toolbarIconButton}
            >
              <AppIcon name="delete" color={colors.danger} size={19} />
            </Pressable>
          </View>
        </View>

        <View style={styles.titleSection}>
          <TextInput
            accessibilityLabel="Note title"
            style={[styles.titleInput, { color: colors.text }]}
            value={title}
            onChangeText={setTitle}
            placeholder="Note title"
            placeholderTextColor={colors.muted}
            maxLength={200}
            returnKeyType="next"
          />
        </View>

        <View style={styles.tagSection}>
          {tags.length > 0 && (
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.tagList}
              keyboardShouldPersistTaps="always"
            >
              {tags.map((tag) => (
                <View key={tag} style={[styles.tagChip, { backgroundColor: colors.chip }]}>
                  <AppIcon name="tag" size={16} color={colors.secondaryText} />
                  <Text numberOfLines={1} style={[styles.tagText, { color: colors.secondaryText }]}>{tag}</Text>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={`Remove ${tag} tag`}
                    onPress={() => void removeTag(tag)}
                    disabled={updateNote.isPending}
                    hitSlop={5}
                  >
                    <AppIcon name="close" size={15} color={colors.muted} />
                  </Pressable>
                </View>
              ))}
            </ScrollView>
          )}
          <TextInput
            accessibilityLabel="Add note tags"
            style={[styles.tagInput, { borderColor: colors.border, color: colors.text }]}
            value={tagInput}
            onChangeText={setTagInput}
            onBlur={() => void addTags()}
            onSubmitEditing={() => void addTags()}
            placeholder=" + Add a tag"
            placeholderTextColor={colors.muted}
            autoCapitalize="none"
            returnKeyType="done"
          />
        </View>

        {mode !== 'preview' && (
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            style={[styles.formatToolbar, { borderBottomColor: colors.border }]}
            contentContainerStyle={styles.formatTools}
            keyboardShouldPersistTaps="always"
          >
            {editorTools.map((tool) => (
              <Pressable
                key={tool.label}
                accessibilityRole="button"
                accessibilityLabel={`Insert ${tool.label} Markdown`}
                onPress={() => insertMarkdown(tool)}
                style={styles.formatButton}
              >
                {'display' in tool && tool.display ? (
                  <Text style={[styles.formatButtonLabel, { color: colors.secondaryText }]}>{tool.display}</Text>
                ) : (
                  <AppIcon name={tool.icon} size={20} color={colors.secondaryText} />
                )}
              </Pressable>
            ))}
          </ScrollView>
        )}

        <View style={styles.editorBody}>
          {mode !== 'preview' ? (
            <TextInput
              accessibilityLabel="Note content"
              style={[styles.contentInput, { color: colors.secondaryText }]}
              value={content}
              onChangeText={setContent}
              onSelectionChange={handleSelectionChange}
              selection={selection}
              placeholder="Start writing..."
              placeholderTextColor={colors.muted}
              multiline
              scrollEnabled={true}
              textAlignVertical="top"
            />
          ) : (
            <ScrollView style={styles.previewPanel} contentContainerStyle={styles.previewContent}>
              <MarkdownPreview content={content} />
            </ScrollView>
          )}
        </View>

        <View style={[styles.modeBar, { borderTopColor: colors.border }]}>
          <View style={[styles.modeSelector, { backgroundColor: colors.chip }]}>
            {([
              { label: 'Edit', value: 'edit' },
              { label: 'Preview', value: 'preview' },
            ] as const).map((option) => (
              <Pressable
                key={option.value}
                accessibilityRole="button"
                accessibilityState={{ selected: mode === option.value }}
                onPress={() => setMode(option.value)}
                style={[styles.modeButton, mode === option.value && { backgroundColor: colors.surface }]}
              >
                <AppIcon name={option.value === 'edit' ? 'edit' : 'preview'} size={17} color={mode === option.value ? colors.accent : colors.muted} />
                <Text style={[styles.modeText, { color: mode === option.value ? colors.text : colors.muted }]}>
                  {option.label}
                </Text>
              </Pressable>
            ))}
          </View>
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

export default function NoteScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { colors } = useTheme();

  if (!id || Array.isArray(id)) {
    return (
      <SafeAreaView style={[styles.centered, { backgroundColor: colors.background }]}>
        <Text style={[styles.errorTitle, { color: colors.danger }]}>Invalid note</Text>
        <Pressable accessibilityRole="button" onPress={() => router.replace('/(app)')}>
          <Text style={[styles.link, { color: colors.accent }]}>Back to notes</Text>
        </Pressable>
      </SafeAreaView>
    );
  }

  return <NoteRouteContent id={id} />;
}

function NoteRouteContent({ id }: { id: string }) {
  const noteQuery = useNote(id);
  const { colors } = useTheme();

  if (noteQuery.isPending) {
    return (
      <SafeAreaView style={[styles.centered, { backgroundColor: colors.background }]}>
        <ActivityIndicator size="large" color={colors.accent} />
        <Text style={[styles.loadingText, { color: colors.muted }]}>Opening note...</Text>
      </SafeAreaView>
    );
  }

  if (noteQuery.isError) {
    return (
      <SafeAreaView style={[styles.centered, { backgroundColor: colors.background }]}>
        <Text style={[styles.errorTitle, { color: colors.danger }]}>Could not open this note</Text>
        <Text style={[styles.errorText, { color: colors.muted }]}>
          {noteQuery.error instanceof Error ? noteQuery.error.message : 'Try again.'}
        </Text>
        <Pressable accessibilityRole="button" onPress={() => void noteQuery.refetch()}>
          <Text style={[styles.link, { color: colors.accent }]}>Try again</Text>
        </Pressable>
      </SafeAreaView>
    );
  }

  return <NoteEditor id={id} note={noteQuery.data} />;
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: '#fff',
  },
  container: {
    flex: 1,
    backgroundColor: '#fff',
  },
  centered: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
    backgroundColor: '#fff',
    gap: 12,
  },
  loadingText: {
    color: '#64748b',
  },
  toolbar: {
    minHeight: 52,
    paddingHorizontal: 12,
    flexDirection: 'row',
    alignItems: 'center',
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: '#e2e8f0',
    gap: 7,
  },
  toolbarIconButton: {
    width: 35,
    height: 36,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 20,
  },
  saveBadge: {
    flex: 1,
    minWidth: 70,
    minHeight: 36,
    paddingHorizontal: 9,
    borderRadius: 20,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  toolbarActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
  },
  toolbarDivider: {
    width: StyleSheet.hairlineWidth,
    height: 22,
    marginHorizontal: 2,
  },
  saveStatus: {
    flexShrink: 1,
    fontSize: 12,
    fontWeight: '600',
  },
  titleSection: {
    paddingHorizontal: 20,
    paddingTop: 12,
    paddingBottom: 2,
  },
  titleInput: {
    color: '#111827',
    fontSize: 29,
    fontWeight: '700',
    paddingVertical: 5,
  },
  tagSection: {
    paddingHorizontal: 20,
    paddingBottom: 7,
    gap: 6,
  },
  tagList: {
    minHeight: 34,
    alignItems: 'center',
    gap: 8,
  },
  tagChip: {
    minHeight: 34,
    maxWidth: 190,
    paddingHorizontal: 10,
    borderRadius: 20,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  tagText: {
    maxWidth: 130,
    fontSize: 14,
    fontWeight: '500',
  },
  tagInput: {
    height: 36,
    paddingHorizontal: 10,
    borderWidth: 1,
    borderStyle: 'dashed',
    borderRadius: 20,
    fontSize: 14,
  },
  modeBar: {
    alignItems: 'center',
    paddingTop: 8,
    paddingBottom: 4,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  modeSelector: {
    flexDirection: 'row',
    alignSelf: 'center',
    padding: 3,
    borderRadius: 25,
    backgroundColor: '#f1f5f9',
  },
  modeButton: {
    minWidth: 100,
    minHeight: 40,
    alignItems: 'center',
    paddingVertical: 5,
    paddingHorizontal: 9,
    borderRadius: 20,
    flexDirection: 'row',
    justifyContent: 'center',
    gap: 5,
  },
  modeText: {
    color: '#475569',
    fontSize: 13,
    fontWeight: '600',
  },
  formatToolbar: {
    height: 42,
    flexGrow: 0,
    flexShrink: 0,
  },
  formatTools: {
    alignItems: 'center',
    paddingHorizontal: 14,
    gap: 5,
  },
  formatButton: {
    width: 36,
    height: 36,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 8,
  },
  formatButtonLabel: {
    fontSize: 13,
    fontWeight: '700',
  },
  editorBody: {
    flex: 1,
    minHeight: 0,
  },
  contentInput: {
    flex: 1,
    minHeight: 0,
    paddingHorizontal: 20,
    paddingTop: 10,
    color: '#334155',
    fontSize: 16,
    lineHeight: 24,
    paddingBottom: 12,
  },
  previewPanel: {
    flex: 1,
  },
  previewContent: {
    flexGrow: 1,
    paddingHorizontal: 20,
    paddingTop: 12,
    paddingBottom: 20,
  },
  errorTitle: {
    color: '#991b1b',
    fontSize: 18,
    fontWeight: '700',
    textAlign: 'center',
  },
  errorText: {
    color: '#64748b',
    textAlign: 'center',
  },
  link: {
    color: '#2563eb',
    fontWeight: '700',
  },
});
