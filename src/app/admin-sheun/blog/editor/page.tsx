'use client';

import * as React from 'react';
import { useSearchParams, useRouter } from 'next/navigation';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import * as z from 'zod';
import {
  ChevronLeft,
  Loader2,
  Plus,
  Image as ImageIcon,
  Type,
  Heading2,
  Quote,
  List,
  Trash2,
  ArrowUp,
  ArrowDown,
  Eye,
  PenLine,
  UploadCloud,
  Bold,
  Italic,
  Link2,
  CheckCircle2,
  Sparkles,
  Save,
  Send,
  Copy,
  X,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Badge } from '@/components/ui/badge';
import Link from 'next/link';
import { useFirestore, useUser } from '@/firebase';
import { doc, getDoc, setDoc, addDoc, serverTimestamp, collection } from 'firebase/firestore';
import { getStorage, ref as storageRef, uploadBytes, getDownloadURL } from 'firebase/storage';
import { useToast } from '@/hooks/use-toast';
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from '@/components/ui/form';
import { Skeleton } from '@/components/ui/skeleton';
import { Switch } from '@/components/ui/switch';
import { cn } from '@/lib/utils';
import BlogContentRenderer, {
  compileBlocksToMarkdown,
  type BlogContentBlock,
} from '@/components/blog/blog-content-renderer';

const blogPostSchema = z.object({
  title: z.string().min(3, 'Title must be at least 3 characters.'),
  slug: z
    .string()
    .min(3, 'Slug must be a URL-friendly string.')
    .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'Slug can only contain lowercase letters, numbers, and hyphens.'),
  excerpt: z.string().optional(),
  content: z.string().default(''),
  imageUrl: z
    .string()
    .refine(
      (val) =>
        !val ||
        val.startsWith('http://') ||
        val.startsWith('https://') ||
        val.startsWith('/') ||
        val.startsWith('data:image/'),
      'Please upload an image or enter a valid image URL.'
    )
    .optional()
    .or(z.literal('')),
  published: z.boolean().default(false),
  category: z.string().min(2, 'Please select a category.'),
});

type BlogPostFormValues = z.infer<typeof blogPostSchema>;

const CATEGORIES = [
  'JAMB / UTME News',
  'Post-Utme/Screening News',
  'Admission News',
  'Study Tips & Exam Guides',
  'Waec/Jamb News',
  'Scholarship and Opportunities',
  'Campus & General Updates',
];

function makeId() {
  return `blk-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

// Compresses an uploaded image in-browser so uploads are fast, reliable, and safe for Firestore fallback
function compressImageToDataUrl(file: File, maxWidth = 1000, quality = 0.78): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Failed to read image file.'));
    reader.onload = () => {
      const img = new window.Image();
      img.onerror = () => reject(new Error('Invalid image file.'));
      img.onload = () => {
        const scale = img.width > maxWidth ? maxWidth / img.width : 1;
        const width = Math.round(img.width * scale);
        const height = Math.round(img.height * scale);
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(String(reader.result));
          return;
        }
        ctx.drawImage(img, 0, 0, width, height);
        resolve(canvas.toDataURL('image/jpeg', quality));
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}

function EditPostSkeleton() {
  return (
    <div className="max-w-6xl mx-auto space-y-6 py-4">
      <div className="flex items-center justify-between">
        <Skeleton className="h-9 w-48" />
        <Skeleton className="h-10 w-44" />
      </div>
      <div className="grid lg:grid-cols-12 gap-6">
        <div className="lg:col-span-8 space-y-4">
          <Skeleton className="h-24 w-full rounded-2xl" />
          <Skeleton className="h-64 w-full rounded-2xl" />
        </div>
        <div className="lg:col-span-4 space-y-4">
          <Skeleton className="h-80 w-full rounded-2xl" />
        </div>
      </div>
    </div>
  );
}

function EditBlogPostContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const postId = searchParams.get('id') || '';
  const isCreateMode = postId === 'create' || !postId;
  const draftStorageKey = `pinnacle_blog_draft_${isCreateMode ? 'new' : postId}`;

  const { toast } = useToast();
  const { user } = useUser();
  const firestore = useFirestore();

  const [isLoading, setIsLoading] = React.useState(!isCreateMode);
  const [isSaving, setIsSaving] = React.useState(false);
  const [viewTab, setViewTab] = React.useState<'write' | 'preview'>('write');
  const [blocks, setBlocks] = React.useState<BlogContentBlock[]>([
    { id: makeId(), type: 'paragraph', paragraphText: '' },
  ]);
  const [uploadingTarget, setUploadingTarget] = React.useState<string | null>(null);
  const [dragOverTarget, setDragOverTarget] = React.useState<string | null>(null);
  const [lastDraftSaved, setLastDraftSaved] = React.useState<string | null>(null);

  const form = useForm<BlogPostFormValues>({
    resolver: zodResolver(blogPostSchema),
    defaultValues: {
      title: '',
      slug: '',
      excerpt: '',
      content: '',
      imageUrl: '',
      published: true,
      category: 'JAMB / UTME News',
    },
  });

  const watchedTitle = form.watch('title');
  const watchedExcerpt = form.watch('excerpt');
  const watchedCategory = form.watch('category');
  const watchedCoverUrl = form.watch('imageUrl');
  const watchedPublished = form.watch('published');

  const generateSlug = (title: string) =>
    title
      .toLowerCase()
      .replace(/[^a-z0-9\s-]/g, '')
      .trim()
      .replace(/\s+/g, '-')
      .slice(0, 60);

  // Auto-generate slug while typing title in create mode
  React.useEffect(() => {
    const subscription = form.watch((value, { name }) => {
      if (name === 'title' && isCreateMode) {
        form.setValue('slug', generateSlug(value.title || ''), { shouldValidate: false });
      }
    });
    return () => subscription.unsubscribe();
  }, [form, isCreateMode]);

  // Fetch existing post when editing
  React.useEffect(() => {
    if (!isCreateMode && firestore && postId) {
      const fetchPost = async () => {
        setIsLoading(true);
        try {
          const postDocRef = doc(firestore, 'blogPosts', postId);
          const docSnap = await getDoc(postDocRef);
          if (docSnap.exists()) {
            const data = docSnap.data();
            form.reset({
              title: data.title || '',
              slug: data.slug || '',
              excerpt: data.excerpt || '',
              content: data.content || '',
              imageUrl: data.imageUrl || '',
              published: data.published ?? true,
              category: data.category || 'JAMB / UTME News',
            });

            if (Array.isArray(data.blocks) && data.blocks.length > 0) {
              setBlocks(data.blocks.map((b: any) => ({ id: b.id || makeId(), ...b })));
            } else {
              setBlocks([{ id: makeId(), type: 'paragraph', paragraphText: data.content || '' }]);
            }
          } else {
            toast({ variant: 'destructive', title: 'Not Found', description: 'Blog post not found.' });
            router.push('/admin-sheun/blog');
          }
        } catch {
          toast({ variant: 'destructive', title: 'Error', description: 'Could not load blog post.' });
        } finally {
          setIsLoading(false);
        }
      };
      fetchPost();
    } else if (isCreateMode && typeof window !== 'undefined') {
      // Restore unsaved local draft if present
      try {
        const saved = localStorage.getItem(draftStorageKey);
        if (saved) {
          const parsed = JSON.parse(saved);
          if (parsed?.values?.title) {
            form.reset(parsed.values);
            if (Array.isArray(parsed.blocks) && parsed.blocks.length > 0) {
              setBlocks(parsed.blocks);
            }
            setLastDraftSaved('Restored local draft');
          }
        }
      } catch {}
    }
  }, [isCreateMode, firestore, postId, form, toast, router, draftStorageKey]);

  // Auto-save draft locally every 3s when content changes
  React.useEffect(() => {
    if (isLoading || typeof window === 'undefined') return;
    const timer = setTimeout(() => {
      const vals = form.getValues();
      if (vals.title || blocks.some((b) => b.paragraphText || b.headingText || b.imageUrl)) {
        try {
          localStorage.setItem(draftStorageKey, JSON.stringify({ values: vals, blocks, savedAt: Date.now() }));
          setLastDraftSaved(
            `Draft saved ${new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`
          );
        } catch {}
      }
    }, 2500);
    return () => clearTimeout(timer);
  }, [watchedTitle, watchedExcerpt, watchedCoverUrl, blocks, isLoading, form, draftStorageKey]);

  // Universal zero-config image uploader (Firebase Storage -> compressed fallback)
  const uploadImageFile = async (target: 'cover' | number, file: File | undefined) => {
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      toast({
        variant: 'destructive',
        title: 'Invalid File',
        description: 'Please upload an image file (JPG, PNG, WebP, GIF).',
      });
      return;
    }

    const targetKey = target === 'cover' ? 'cover' : `block-${target}`;
    setUploadingTarget(targetKey);

    try {
      let uploadedUrl = '';

      // 1. Try Firebase Storage first
      try {
        const storage = getStorage();
        const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, '_');
        const fileRef = storageRef(storage, `blog-images/${Date.now()}-${safeName}`);
        await uploadBytes(fileRef, file, { contentType: file.type });
        uploadedUrl = await getDownloadURL(fileRef);
      } catch {
        // Storage unavailable or blocked -> use compressed inline fallback seamlessly
      }

      // 2. Reliable compressed fallback
      if (!uploadedUrl) {
        uploadedUrl = await compressImageToDataUrl(file, 1000, 0.78);
      }

      if (target === 'cover') {
        form.setValue('imageUrl', uploadedUrl, { shouldValidate: true, shouldDirty: true });
      } else {
        updateBlock(target, { imageUrl: uploadedUrl });
      }

      toast({
        variant: 'success',
        title: 'Photo Added',
        description: target === 'cover' ? 'Cover photo updated.' : 'Section photo uploaded cleanly.',
      });
    } catch (err: any) {
      toast({
        variant: 'destructive',
        title: 'Upload Failed',
        description: err?.message || 'Could not process this photo. Please try another file.',
      });
    } finally {
      setUploadingTarget(null);
    }
  };

  // Block operations
  const createBlock = (type: BlogContentBlock['type']): BlogContentBlock => {
    switch (type) {
      case 'heading':
        return { id: makeId(), type: 'heading', headingText: '', headingLevel: 'h2' };
      case 'image':
        return { id: makeId(), type: 'image', imageUrl: '', imageCaption: '', imageAlign: 'full' };
      case 'quote':
        return { id: makeId(), type: 'quote', quoteText: '', quoteAuthor: '' };
      case 'list':
        return { id: makeId(), type: 'list', listItems: [''], listStyle: 'bullet' };
      default:
        return { id: makeId(), type: 'paragraph', paragraphText: '' };
    }
  };

  const insertBlockAt = (index: number, type: BlogContentBlock['type']) => {
    const updated = [...blocks];
    updated.splice(index, 0, createBlock(type));
    setBlocks(updated);
  };

  const updateBlock = (index: number, patch: Partial<BlogContentBlock>) => {
    setBlocks((prev) => prev.map((b, i) => (i === index ? { ...b, ...patch } : b)));
  };

  const removeBlock = (index: number) => {
    setBlocks((prev) => prev.filter((_, i) => i !== index));
  };

  const moveBlock = (index: number, direction: 'up' | 'down') => {
    if (direction === 'up' && index === 0) return;
    if (direction === 'down' && index === blocks.length - 1) return;
    setBlocks((prev) => {
      const next = [...prev];
      const swap = direction === 'up' ? index - 1 : index + 1;
      [next[index], next[swap]] = [next[swap], next[index]];
      return next;
    });
  };

  const duplicateBlock = (index: number) => {
    setBlocks((prev) => {
      const next = [...prev];
      const copy = { ...next[index], id: makeId() };
      next.splice(index + 1, 0, copy);
      return next;
    });
  };

  const applyParagraphFormat = (index: number, formatType: 'bold' | 'italic' | 'link' | 'bullet') => {
    const current = blocks[index]?.paragraphText || '';
    let addition = '';
    if (formatType === 'bold') addition = '**bold text**';
    if (formatType === 'italic') addition = '*italic text*';
    if (formatType === 'link') addition = '[link text](https://pinnacleacademia.com)';
    if (formatType === 'bullet') addition = '\n- List point';
    const spacer = current && !current.endsWith(' ') && !current.endsWith('\n') && formatType !== 'bullet' ? ' ' : '';
    updateBlock(index, { paragraphText: `${current}${spacer}${addition}` });
  };

  // Word count & stats
  const { wordCount, readTimeMins, imageCount } = React.useMemo(() => {
    const md = compileBlocksToMarkdown(blocks);
    const cleanText = md.replace(/!\[.*?\]\(.*?\)/g, '').replace(/[#*_>`-]/g, ' ');
    const words = cleanText.trim() ? cleanText.trim().split(/\s+/).length : 0;
    const imgs = blocks.filter((b) => b.type === 'image' && b.imageUrl).length + (watchedCoverUrl ? 1 : 0);
    return {
      wordCount: words,
      readTimeMins: Math.max(1, Math.ceil(words / 200)),
      imageCount: imgs,
    };
  }, [blocks, watchedCoverUrl]);

  const handleSave = async (publishOverride?: boolean) => {
    if (typeof publishOverride === 'boolean') {
      form.setValue('published', publishOverride);
    }

    const isValid = await form.trigger();
    if (!isValid) {
      toast({
        variant: 'destructive',
        title: 'Check Required Fields',
        description: 'Please enter a valid Title, Slug, and Category before saving.',
      });
      return;
    }

    const values = form.getValues();
    if (!firestore || !user) {
      toast({ variant: 'destructive', title: 'Not Signed In', description: 'Please sign in as admin first.' });
      return;
    }

    setIsSaving(true);
    const compiledContent = compileBlocksToMarkdown(blocks);

    try {
      const payload = {
        ...values,
        published: typeof publishOverride === 'boolean' ? publishOverride : values.published,
        content: compiledContent,
        blocks,
        updatedAt: serverTimestamp(),
      };

      if (isCreateMode) {
        await addDoc(collection(firestore, 'blogPosts'), {
          ...payload,
          authorId: user.uid,
          authorName: user.displayName || 'Pinnacle Editorial',
          createdAt: serverTimestamp(),
        });
        toast({
          variant: 'success',
          title: payload.published ? 'Blog Published Live!' : 'Draft Saved',
          description: payload.published
            ? 'Your article and photos are now live on Pinnacle Academia.'
            : 'Saved as a draft. You can publish it anytime.',
        });
      } else {
        await setDoc(doc(firestore, 'blogPosts', postId), payload, { merge: true });
        toast({
          variant: 'success',
          title: 'Changes Saved!',
          description: 'Your blog article has been updated.',
        });
      }

      if (typeof window !== 'undefined') {
        localStorage.removeItem(draftStorageKey);
      }
      router.push('/admin-sheun/blog');
    } catch (error: any) {
      toast({
        variant: 'destructive',
        title: 'Save Failed',
        description: error?.message || 'An unexpected error occurred while saving.',
      });
    } finally {
      setIsSaving(false);
    }
  };

  if (isLoading) return <EditPostSkeleton />;

  return (
    <Form {...form}>
      <div className="max-w-7xl mx-auto pb-20 space-y-6">
        {/* Sticky Top Studio Bar */}
        <div className="sticky top-0 z-20 -mx-4 px-4 py-3 bg-background/90 backdrop-blur-md border-b flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <Button variant="outline" size="icon" className="h-9 w-9 rounded-xl" asChild>
              <Link href="/admin-sheun/blog">
                <ChevronLeft className="h-4 w-4" />
              </Link>
            </Button>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-lg font-extrabold tracking-tight">
                  {isCreateMode ? 'Write New Blog Post' : 'Edit Blog Post'}
                </h1>
                <Badge variant={watchedPublished ? 'default' : 'secondary'} className="text-[10px]">
                  {watchedPublished ? 'Live' : 'Draft'}
                </Badge>
              </div>
              <p className="text-[11px] text-muted-foreground">
                {wordCount} words • {readTimeMins} min read • {imageCount} photo{imageCount === 1 ? '' : 's'}
                {lastDraftSaved ? ` • ${lastDraftSaved}` : ''}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            {/* Write / Preview Mode Switcher */}
            <div className="inline-flex rounded-xl bg-muted p-1 border">
              <button
                type="button"
                onClick={() => setViewTab('write')}
                className={cn(
                  'flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition-all',
                  viewTab === 'write' ? 'bg-background text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground'
                )}
              >
                <PenLine className="h-3.5 w-3.5" /> Write
              </button>
              <button
                type="button"
                onClick={() => setViewTab('preview')}
                className={cn(
                  'flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition-all',
                  viewTab === 'preview' ? 'bg-background text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground'
                )}
              >
                <Eye className="h-3.5 w-3.5" /> Live Preview
              </button>
            </div>

            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={isSaving}
              onClick={() => handleSave(false)}
              className="rounded-xl h-9 font-semibold gap-1.5"
            >
              <Save className="h-3.5 w-3.5" /> Save Draft
            </Button>

            <Button
              type="button"
              size="sm"
              disabled={isSaving}
              onClick={() => handleSave(true)}
              className="rounded-xl h-9 font-bold gap-1.5 bg-emerald-600 hover:bg-emerald-700 text-white"
            >
              {isSaving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-3.5 w-3.5" />}
              {isCreateMode ? 'Publish Live' : 'Update & Publish'}
            </Button>
          </div>
        </div>

        {/* LIVE PREVIEW MODE */}
        {viewTab === 'preview' ? (
          <Card className="max-w-4xl mx-auto rounded-3xl overflow-hidden shadow-lg bg-white text-slate-900 border">
            <CardContent className="p-8 md:p-12 space-y-8">
              <div className="space-y-4">
                <Badge className="bg-orange-100 text-orange-700 hover:bg-orange-100 border-0 uppercase text-[11px] font-bold">
                  {watchedCategory || 'JAMB / UTME News'}
                </Badge>
                <h1 className="text-3xl md:text-4xl font-black tracking-tight text-slate-950 leading-tight">
                  {watchedTitle || 'Untitled Blog Post'}
                </h1>
                {watchedExcerpt && <p className="text-lg text-slate-500 leading-relaxed">{watchedExcerpt}</p>}
                <p className="text-xs font-bold uppercase tracking-wider text-slate-400">
                  {user?.displayName || 'Pinnacle Editorial'} • {readTimeMins} min read
                </p>
              </div>

              {watchedCoverUrl && (
                <div className="overflow-hidden rounded-3xl border border-slate-100 shadow-sm">
                  <img src={watchedCoverUrl} alt="Cover" className="w-full max-h-[460px] object-cover" />
                </div>
              )}

              <BlogContentRenderer blocks={blocks} />
            </CardContent>
          </Card>
        ) : (
          /* WRITE MODE — 2 COLUMN STUDIO */
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            {/* LEFT WRITING CANVAS */}
            <div className="lg:col-span-8 space-y-5">
              {/* Headline & Summary Card */}
              <Card className="rounded-2xl shadow-sm">
                <CardContent className="p-6 space-y-4">
                  <FormField
                    control={form.control}
                    name="title"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                          Article Headline
                        </FormLabel>
                        <FormControl>
                          <Input
                            placeholder="Write an attention-grabbing blog title..."
                            className="text-xl md:text-2xl font-extrabold h-14 border-0 border-b rounded-none px-0 focus-visible:ring-0 focus-visible:border-primary bg-transparent"
                            {...field}
                          />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />

                  <FormField
                    control={form.control}
                    name="excerpt"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                          Short Summary (Shown on Blog Cards)
                        </FormLabel>
                        <FormControl>
                          <Textarea
                            placeholder="Write 1–2 engaging sentences summarizing what students will learn..."
                            className="min-h-[72px] resize-none bg-muted/30 rounded-xl"
                            {...field}
                          />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                </CardContent>
              </Card>

              {/* Article Sections Builder */}
              <div className="space-y-3">
                <div className="flex items-center justify-between px-1">
                  <div>
                    <h2 className="text-base font-extrabold flex items-center gap-2">
                      <Sparkles className="h-4 w-4 text-primary" />
                      Article Sections
                    </h2>
                    <p className="text-xs text-muted-foreground">
                      Add headings, paragraphs, photos, quotes, and lists in any order — insert images between any section!
                    </p>
                  </div>
                </div>

                {blocks.map((block, index) => {
                  const blockUploadKey = `block-${index}`;
                  const isUploadingThis = uploadingTarget === blockUploadKey;
                  const isDragOverThis = dragOverTarget === blockUploadKey;

                  return (
                    <React.Fragment key={block.id || index}>
                      <Card className="rounded-2xl border shadow-sm overflow-hidden transition-all hover:border-primary/40">
                        {/* Block Header Toolbar */}
                        <div className="flex items-center justify-between px-4 py-2.5 bg-muted/40 border-b">
                          <div className="flex items-center gap-2">
                            <Badge variant="outline" className="text-[10px] font-bold uppercase tracking-wider">
                              Section {index + 1}
                            </Badge>
                            <span className="text-xs font-bold text-muted-foreground capitalize flex items-center gap-1.5">
                              {block.type === 'heading' && <><Heading2 className="h-3.5 w-3.5 text-primary" /> Section Heading</>}
                              {block.type === 'paragraph' && <><Type className="h-3.5 w-3.5 text-primary" /> Paragraph</>}
                              {block.type === 'image' && <><ImageIcon className="h-3.5 w-3.5 text-emerald-600" /> Photo / Image</>}
                              {block.type === 'quote' && <><Quote className="h-3.5 w-3.5 text-amber-600" /> Highlight / Quote</>}
                              {block.type === 'list' && <><List className="h-3.5 w-3.5 text-blue-600" /> Bullet / Steps List</>}
                            </span>
                          </div>

                          <div className="flex items-center gap-1">
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon"
                              className="h-7 w-7"
                              disabled={index === 0}
                              onClick={() => moveBlock(index, 'up')}
                              title="Move Up"
                            >
                              <ArrowUp className="h-3.5 w-3.5" />
                            </Button>
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon"
                              className="h-7 w-7"
                              disabled={index === blocks.length - 1}
                              onClick={() => moveBlock(index, 'down')}
                              title="Move Down"
                            >
                              <ArrowDown className="h-3.5 w-3.5" />
                            </Button>
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon"
                              className="h-7 w-7"
                              onClick={() => duplicateBlock(index)}
                              title="Duplicate Section"
                            >
                              <Copy className="h-3.5 w-3.5" />
                            </Button>
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon"
                              className="h-7 w-7 text-destructive hover:text-destructive hover:bg-destructive/10"
                              onClick={() => removeBlock(index)}
                              title="Remove Section"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </Button>
                          </div>
                        </div>

                        <CardContent className="p-4 space-y-3">
                          {/* HEADING BLOCK */}
                          {block.type === 'heading' && (
                            <div className="flex flex-col sm:flex-row gap-2">
                              <div className="inline-flex rounded-lg border bg-muted/40 p-0.5 shrink-0 self-start">
                                {(['h2', 'h3'] as const).map((lvl) => (
                                  <button
                                    key={lvl}
                                    type="button"
                                    onClick={() => updateBlock(index, { headingLevel: lvl })}
                                    className={cn(
                                      'px-2.5 py-1.5 rounded-md text-xs font-bold uppercase',
                                      (block.headingLevel || 'h2') === lvl
                                        ? 'bg-primary text-primary-foreground'
                                        : 'text-muted-foreground'
                                    )}
                                  >
                                    {lvl}
                                  </button>
                                ))}
                              </div>
                              <Input
                                value={block.headingText || ''}
                                onChange={(e) => updateBlock(index, { headingText: e.target.value })}
                                placeholder="e.g. How to Score 300+ in JAMB 2026"
                                className="font-bold text-base flex-1"
                              />
                            </div>
                          )}

                          {/* PARAGRAPH BLOCK */}
                          {block.type === 'paragraph' && (
                            <div className="space-y-2">
                              <div className="flex items-center gap-1 pb-1">
                                <Button
                                  type="button"
                                  size="sm"
                                  variant="ghost"
                                  className="h-7 px-2 text-xs gap-1"
                                  onClick={() => applyParagraphFormat(index, 'bold')}
                                >
                                  <Bold className="h-3.5 w-3.5" /> Bold
                                </Button>
                                <Button
                                  type="button"
                                  size="sm"
                                  variant="ghost"
                                  className="h-7 px-2 text-xs gap-1"
                                  onClick={() => applyParagraphFormat(index, 'italic')}
                                >
                                  <Italic className="h-3.5 w-3.5" /> Italic
                                </Button>
                                <Button
                                  type="button"
                                  size="sm"
                                  variant="ghost"
                                  className="h-7 px-2 text-xs gap-1"
                                  onClick={() => applyParagraphFormat(index, 'link')}
                                >
                                  <Link2 className="h-3.5 w-3.5" /> Link
                                </Button>
                                <Button
                                  type="button"
                                  size="sm"
                                  variant="ghost"
                                  className="h-7 px-2 text-xs gap-1"
                                  onClick={() => applyParagraphFormat(index, 'bullet')}
                                >
                                  <List className="h-3.5 w-3.5" /> Point
                                </Button>
                              </div>
                              <Textarea
                                value={block.paragraphText || ''}
                                onChange={(e) => updateBlock(index, { paragraphText: e.target.value })}
                                placeholder="Write your paragraph content seamlessly here..."
                                className="min-h-[130px] text-sm leading-relaxed rounded-xl resize-y"
                              />
                            </div>
                          )}

                          {/* IMAGE BLOCK */}
                          {block.type === 'image' && (
                            <div className="space-y-3">
                              {block.imageUrl ? (
                                <div className="space-y-3">
                                  <div className="relative overflow-hidden rounded-2xl border bg-muted/20">
                                    <img
                                      src={block.imageUrl}
                                      alt={block.imageCaption || 'Uploaded section image'}
                                      className="w-full max-h-[360px] object-cover"
                                    />
                                    <div className="absolute top-3 right-3 flex gap-2">
                                      <label className="cursor-pointer bg-black/70 hover:bg-black text-white text-xs font-bold px-3 py-1.5 rounded-lg flex items-center gap-1.5">
                                        <UploadCloud className="h-3.5 w-3.5" /> Replace
                                        <input
                                          type="file"
                                          accept="image/*"
                                          className="hidden"
                                          onChange={(e) => uploadImageFile(index, e.target.files?.[0])}
                                        />
                                      </label>
                                      <button
                                        type="button"
                                        onClick={() => updateBlock(index, { imageUrl: '' })}
                                        className="bg-red-600/90 hover:bg-red-700 text-white p-1.5 rounded-lg"
                                        title="Remove photo"
                                      >
                                        <X className="h-4 w-4" />
                                      </button>
                                    </div>
                                  </div>

                                  <div className="flex flex-wrap items-center justify-between gap-2">
                                    <span className="text-xs font-semibold text-muted-foreground">Display Size:</span>
                                    <div className="inline-flex gap-1">
                                      {(
                                        [
                                          { id: 'full', label: 'Full Width' },
                                          { id: 'wide', label: 'Medium' },
                                          { id: 'center', label: 'Centered' },
                                        ] as const
                                      ).map((opt) => (
                                        <button
                                          key={opt.id}
                                          type="button"
                                          onClick={() => updateBlock(index, { imageAlign: opt.id })}
                                          className={cn(
                                            'px-2.5 py-1 rounded-lg text-xs font-semibold border',
                                            (block.imageAlign || 'full') === opt.id
                                              ? 'bg-primary text-primary-foreground border-primary'
                                              : 'bg-background text-muted-foreground hover:text-foreground'
                                          )}
                                        >
                                          {opt.label}
                                        </button>
                                      ))}
                                    </div>
                                  </div>
                                </div>
                              ) : (
                                <label
                                  onDragOver={(e) => {
                                    e.preventDefault();
                                    setDragOverTarget(blockUploadKey);
                                  }}
                                  onDragLeave={() => setDragOverTarget(null)}
                                  onDrop={(e) => {
                                    e.preventDefault();
                                    setDragOverTarget(null);
                                    uploadImageFile(index, e.dataTransfer.files?.[0]);
                                  }}
                                  className={cn(
                                    'flex flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed p-8 text-center cursor-pointer transition-all',
                                    isDragOverThis
                                      ? 'border-primary bg-primary/10'
                                      : 'border-border hover:border-primary/60 hover:bg-muted/30'
                                  )}
                                >
                                  {isUploadingThis ? (
                                    <>
                                      <Loader2 className="h-8 w-8 animate-spin text-primary" />
                                      <span className="text-sm font-bold">Uploading photo...</span>
                                    </>
                                  ) : (
                                    <>
                                      <div className="h-12 w-12 rounded-2xl bg-primary/10 text-primary flex items-center justify-center">
                                        <UploadCloud className="h-6 w-6" />
                                      </div>
                                      <div>
                                        <p className="text-sm font-bold">Click to upload or drag & drop photo here</p>
                                        <p className="text-xs text-muted-foreground mt-0.5">
                                          PNG, JPG, WebP supported — automatically optimized for fast loading
                                        </p>
                                      </div>
                                    </>
                                  )}
                                  <input
                                    type="file"
                                    accept="image/*"
                                    className="hidden"
                                    onChange={(e) => uploadImageFile(index, e.target.files?.[0])}
                                  />
                                </label>
                              )}

                              <div className="grid sm:grid-cols-2 gap-2">
                                <Input
                                  value={block.imageCaption || ''}
                                  onChange={(e) => updateBlock(index, { imageCaption: e.target.value })}
                                  placeholder="Image caption (optional, shown under photo)"
                                  className="text-xs rounded-xl"
                                />
                                <Input
                                  value={block.imageUrl?.startsWith('data:') ? '' : block.imageUrl || ''}
                                  onChange={(e) => updateBlock(index, { imageUrl: e.target.value })}
                                  placeholder="Or paste an external image URL..."
                                  className="text-xs rounded-xl"
                                />
                              </div>
                            </div>
                          )}

                          {/* QUOTE / TIP BLOCK */}
                          {block.type === 'quote' && (
                            <div className="space-y-2 border-l-4 border-orange-500 pl-3">
                              <Textarea
                                value={block.quoteText || ''}
                                onChange={(e) => updateBlock(index, { quoteText: e.target.value })}
                                placeholder="Write a highlighted exam tip, key quote, or important announcement..."
                                className="min-h-[80px] rounded-xl"
                              />
                              <Input
                                value={block.quoteAuthor || ''}
                                onChange={(e) => updateBlock(index, { quoteAuthor: e.target.value })}
                                placeholder="Source or Author (optional, e.g. JAMB Official Guide)"
                                className="text-xs rounded-xl"
                              />
                            </div>
                          )}

                          {/* LIST BLOCK */}
                          {block.type === 'list' && (
                            <div className="space-y-2">
                              <div className="flex items-center gap-2">
                                <span className="text-xs text-muted-foreground font-semibold">Style:</span>
                                {(['bullet', 'numbered'] as const).map((style) => (
                                  <button
                                    key={style}
                                    type="button"
                                    onClick={() => updateBlock(index, { listStyle: style })}
                                    className={cn(
                                      'px-2.5 py-1 rounded-lg text-xs font-semibold border capitalize',
                                      (block.listStyle || 'bullet') === style
                                        ? 'bg-primary text-primary-foreground border-primary'
                                        : 'bg-background text-muted-foreground'
                                    )}
                                  >
                                    {style}
                                  </button>
                                ))}
                              </div>
                              <Textarea
                                value={(block.listItems || ['']).join('\n')}
                                onChange={(e) => updateBlock(index, { listItems: e.target.value.split('\n') })}
                                placeholder={'Write one item per line:\nRegister early before the deadline\nPractice 4 UTME subjects daily\nReview past question explanations'}
                                className="min-h-[110px] rounded-xl text-sm"
                              />
                            </div>
                          )}
                        </CardContent>
                      </Card>

                      {/* Inline "+ Insert Section Here" bar between every block! */}
                      <div className="flex flex-wrap items-center justify-center gap-1.5 py-1 opacity-75 hover:opacity-100 transition-opacity">
                        <span className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground mr-1">
                          Insert below:
                        </span>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          className="h-7 px-2.5 text-[11px] rounded-full gap-1 border-dashed"
                          onClick={() => insertBlockAt(index + 1, 'paragraph')}
                        >
                          <Plus className="h-3 w-3" /> Text
                        </Button>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          className="h-7 px-2.5 text-[11px] rounded-full gap-1 border-dashed border-emerald-500/40 text-emerald-700 hover:bg-emerald-50"
                          onClick={() => insertBlockAt(index + 1, 'image')}
                        >
                          <ImageIcon className="h-3 w-3" /> Photo
                        </Button>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          className="h-7 px-2.5 text-[11px] rounded-full gap-1 border-dashed"
                          onClick={() => insertBlockAt(index + 1, 'heading')}
                        >
                          <Heading2 className="h-3 w-3" /> Heading
                        </Button>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          className="h-7 px-2.5 text-[11px] rounded-full gap-1 border-dashed"
                          onClick={() => insertBlockAt(index + 1, 'list')}
                        >
                          <List className="h-3 w-3" /> List
                        </Button>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          className="h-7 px-2.5 text-[11px] rounded-full gap-1 border-dashed"
                          onClick={() => insertBlockAt(index + 1, 'quote')}
                        >
                          <Quote className="h-3 w-3" /> Tip / Quote
                        </Button>
                      </div>
                    </React.Fragment>
                  );
                })}

                {blocks.length === 0 && (
                  <Card className="border-dashed p-10 text-center space-y-3 rounded-2xl">
                    <p className="text-sm text-muted-foreground">Start writing by adding your first section.</p>
                    <div className="flex justify-center gap-2 flex-wrap">
                      <Button type="button" onClick={() => insertBlockAt(0, 'paragraph')}>
                        + Paragraph
                      </Button>
                      <Button type="button" variant="outline" onClick={() => insertBlockAt(0, 'image')}>
                        + Photo
                      </Button>
                      <Button type="button" variant="outline" onClick={() => insertBlockAt(0, 'heading')}>
                        + Heading
                      </Button>
                    </div>
                  </Card>
                )}
              </div>
            </div>

            {/* RIGHT SETTINGS SIDEBAR */}
            <div className="lg:col-span-4 space-y-5 lg:sticky lg:top-24">
              {/* Featured Cover Photo Card */}
              <Card className="rounded-2xl shadow-sm">
                <CardHeader className="pb-3">
                  <CardTitle className="text-sm font-bold flex items-center gap-2">
                    <ImageIcon className="h-4 w-4 text-primary" />
                    Featured Cover Photo
                  </CardTitle>
                  <CardDescription className="text-xs">
                    Shown on the main blog page card and at the top of this article.
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-3">
                  <FormField
                    control={form.control}
                    name="imageUrl"
                    render={({ field }) => (
                      <FormItem>
                        {field.value ? (
                          <div className="relative overflow-hidden rounded-xl border bg-muted/20">
                            <img src={field.value} alt="Cover" className="w-full aspect-[16/10] object-cover" />
                            <div className="absolute top-2 right-2 flex gap-1.5">
                              <label className="cursor-pointer bg-black/75 hover:bg-black text-white text-[11px] font-bold px-2.5 py-1 rounded-lg">
                                Change
                                <input
                                  type="file"
                                  accept="image/*"
                                  className="hidden"
                                  onChange={(e) => uploadImageFile('cover', e.target.files?.[0])}
                                />
                              </label>
                              <button
                                type="button"
                                onClick={() => form.setValue('imageUrl', '')}
                                className="bg-red-600 text-white p-1 rounded-lg"
                              >
                                <X className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          </div>
                        ) : (
                          <label
                            onDragOver={(e) => {
                              e.preventDefault();
                              setDragOverTarget('cover');
                            }}
                            onDragLeave={() => setDragOverTarget(null)}
                            onDrop={(e) => {
                              e.preventDefault();
                              setDragOverTarget(null);
                              uploadImageFile('cover', e.dataTransfer.files?.[0]);
                            }}
                            className={cn(
                              'flex flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed p-6 text-center cursor-pointer transition-all',
                              dragOverTarget === 'cover'
                                ? 'border-primary bg-primary/10'
                                : 'border-border hover:border-primary/60 hover:bg-muted/30'
                            )}
                          >
                            {uploadingTarget === 'cover' ? (
                              <Loader2 className="h-6 w-6 animate-spin text-primary" />
                            ) : (
                              <>
                                <UploadCloud className="h-7 w-7 text-primary" />
                                <span className="text-xs font-bold">Upload Cover Photo</span>
                                <span className="text-[10px] text-muted-foreground">Drag & drop or click to pick</span>
                              </>
                            )}
                            <input
                              type="file"
                              accept="image/*"
                              className="hidden"
                              onChange={(e) => uploadImageFile('cover', e.target.files?.[0])}
                            />
                          </label>
                        )}

                        <FormControl>
                          <Input
                            placeholder="Or paste cover image URL..."
                            className="text-xs h-9 rounded-xl mt-2"
                            value={field.value?.startsWith('data:') ? '' : field.value || ''}
                            onChange={(e) => field.onChange(e.target.value)}
                          />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                </CardContent>
              </Card>

              {/* Post Settings Card */}
              <Card className="rounded-2xl shadow-sm">
                <CardHeader className="pb-3">
                  <CardTitle className="text-sm font-bold">Post Settings</CardTitle>
                </CardHeader>
                <CardContent className="space-y-4">
                  <FormField
                    control={form.control}
                    name="category"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel className="text-xs font-bold">Category</FormLabel>
                        <FormControl>
                          <select
                            className="w-full px-3 py-2.5 rounded-xl border bg-background text-sm focus:outline-none focus:ring-2 focus:ring-primary/20"
                            {...field}
                          >
                            {CATEGORIES.map((cat) => (
                              <option key={cat} value={cat}>
                                {cat}
                              </option>
                            ))}
                          </select>
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />

                  <FormField
                    control={form.control}
                    name="slug"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel className="text-xs font-bold">URL Slug</FormLabel>
                        <FormControl>
                          <Input placeholder="jamb-utme-2026-guide" className="text-xs font-mono rounded-xl" {...field} />
                        </FormControl>
                        <p className="text-[10px] text-muted-foreground truncate">
                          pinnacleacademia.com/blog/{field.value || 'your-slug'}
                        </p>
                        <FormMessage />
                      </FormItem>
                    )}
                  />

                  <FormField
                    control={form.control}
                    name="published"
                    render={({ field }) => (
                      <FormItem className="flex flex-row items-center justify-between rounded-xl border p-3 bg-muted/20">
                        <div>
                          <FormLabel className="text-xs font-bold">Visible to Public</FormLabel>
                          <p className="text-[11px] text-muted-foreground">Readers can view & comment</p>
                        </div>
                        <FormControl>
                          <Switch checked={field.value} onCheckedChange={field.onChange} />
                        </FormControl>
                      </FormItem>
                    )}
                  />

                  <div className="rounded-xl bg-emerald-500/10 border border-emerald-500/20 p-3 flex items-start gap-2 text-[11px] text-emerald-700 dark:text-emerald-400">
                    <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5" />
                    <span>Reader comments & replies are automatically enabled on every published blog post.</span>
                  </div>
                </CardContent>
              </Card>
            </div>
          </div>
        )}
      </div>
    </Form>
  );
}

export default function EditBlogPostPage() {
  return (
    <React.Suspense fallback={<EditPostSkeleton />}>
      <EditBlogPostContent />
    </React.Suspense>
  );
}
