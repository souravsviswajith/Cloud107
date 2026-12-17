import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  Cloud,
  Database,
  Loader2,
  LogOut,
  Pencil,
  Plus,
  RefreshCw,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import { useFirebaseAuth } from './AuthProvider';
import {
  createWorkspaceProfile,
  deleteWorkspaceProfile,
  listActivityLogs,
  listWorkspaceProfiles,
  recordActivityLog,
  updateWorkspaceProfileConfig,
  updateWorkspaceProfileStatus,
  type CloudActivityLog,
  type CloudWorkspaceProfile,
} from '../lib/firebase';
import {
  MAX_NOTES_LENGTH,
  MAX_WORKSPACE_NAME_LENGTH,
  VALID_REGIONS,
  validateWorkspaceProfileInput,
  type WorkspaceRegion,
} from '../lib/firebaseValidation';

export function CloudProfilesPanel() {
  const {
    firebaseReady,
    firebaseUser,
    firebaseConfigured,
    firebaseError,
    projectId,
    signInBusy,
    signInError,
    signInWithGoogle,
    signOutFirebase,
  } = useFirebaseAuth();

  const [profiles, setProfiles] = useState<CloudWorkspaceProfile[]>([]);
  const [activityLogs, setActivityLogs] = useState<CloudActivityLog[]>([]);
  const [loading, setLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [panelError, setPanelError] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [region, setRegion] = useState<WorkspaceRegion>('asia-south1');
  const [cpuCores, setCpuCores] = useState('4');
  const [memoryGb, setMemoryGb] = useState('16');
  const [notes, setNotes] = useState('');

  const uid = firebaseUser?.uid ?? null;

  const loadCloudData = useCallback(async () => {
    if (!firebaseReady || !uid) return;
    setLoading(true);
    setPanelError(null);
    try {
      const [nextProfiles, nextLogs] = await Promise.all([
        listWorkspaceProfiles(uid),
        listActivityLogs(uid),
      ]);
      setProfiles(nextProfiles);
      setActivityLogs(nextLogs);
    } catch (error) {
      setPanelError(error instanceof Error ? error.message : 'Failed to load Firestore profiles.');
    } finally {
      setLoading(false);
    }
  }, [firebaseReady, uid]);

  useEffect(() => {
    if (!firebaseReady || !uid) {
      setProfiles([]);
      setActivityLogs([]);
      return;
    }
    void loadCloudData();
  }, [firebaseReady, uid, loadCloudData]);

  const resetForm = () => {
    setEditingId(null);
    setName('');
    setRegion('asia-south1');
    setCpuCores('4');
    setMemoryGb('16');
    setNotes('');
  };

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (!uid) return;

    const validation = validateWorkspaceProfileInput({
      name,
      region,
      cpuCores: Number(cpuCores),
      memoryGb: Number(memoryGb),
      notes,
    });

    if (!validation.valid || !validation.value) {
      setPanelError(validation.error || 'Invalid environment profile input.');
      return;
    }

    setSubmitting(true);
    setPanelError(null);
    setStatusMessage(null);
    try {
      if (editingId) {
        await updateWorkspaceProfileConfig(uid, editingId, validation.value);
        await recordActivityLog(uid, 'Updated cloud profile', validation.value.name, 'Completed');
        setStatusMessage(`Updated "${validation.value.name}" in Firestore.`);
      } else {
        await createWorkspaceProfile(uid, validation.value);
        await recordActivityLog(uid, 'Created cloud profile', validation.value.name, 'Completed');
        setStatusMessage(`Saved "${validation.value.name}" to Firestore.`);
      }
      resetForm();
      await loadCloudData();
    } catch (error) {
      setPanelError(error instanceof Error ? error.message : 'Failed to save cloud profile.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleStartEdit = (profile: CloudWorkspaceProfile) => {
    setEditingId(profile.id);
    setName(profile.name);
    setRegion(profile.region);
    setCpuCores(String(profile.cpuCores));
    setMemoryGb(String(profile.memoryGb));
    setNotes(profile.notes);
    setPanelError(null);
  };

  const handleToggleStatus = async (profile: CloudWorkspaceProfile) => {
    if (!uid || profile.status === 'archived') return;
    const nextStatus = profile.status === 'ready' ? 'stopped' : 'ready';
    setPanelError(null);
    try {
      await updateWorkspaceProfileStatus(uid, profile.id, nextStatus);
      await recordActivityLog(uid, `Set profile ${nextStatus}`, profile.name, 'Completed');
      await loadCloudData();
    } catch (error) {
      setPanelError(error instanceof Error ? error.message : 'Failed to update profile status.');
    }
  };

  const handleArchive = async (profile: CloudWorkspaceProfile) => {
    if (!uid || profile.status === 'archived') return;
    setPanelError(null);
    try {
      await updateWorkspaceProfileStatus(uid, profile.id, 'archived');
      await recordActivityLog(uid, 'Archived cloud profile', profile.name, 'Completed');
      await loadCloudData();
    } catch (error) {
      setPanelError(error instanceof Error ? error.message : 'Failed to archive profile.');
    }
  };

  const handleDelete = async (profile: CloudWorkspaceProfile) => {
    if (!uid) return;
    setPanelError(null);
    try {
      await deleteWorkspaceProfile(uid, profile.id);
      await recordActivityLog(uid, 'Deleted cloud profile', profile.name, 'Completed');
      if (editingId === profile.id) {
        resetForm();
      }
      setStatusMessage(`Deleted "${profile.name}" from Firestore.`);
      await loadCloudData();
    } catch (error) {
      setPanelError(error instanceof Error ? error.message : 'Failed to delete profile.');
    }
  };

  return (
    <section className="rounded-2xl border border-white/[0.08] bg-white/[0.02] p-6 space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-white/5 pb-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-neutral-400">
            <Database size={13} className="text-blue-400" />
            Firebase Cloud Sync
          </div>
          <h3 className="text-base font-medium text-white">
            Saved Environment Profiles
          </h3>
          <p className="text-xs text-neutral-400">
            {firebaseUser
              ? `Synced to Firestore (${projectId || 'Firebase'}) as ${firebaseUser.email || firebaseUser.displayName}.`
              : firebaseConfigured
                ? 'Sign in with Google to persist environment profiles and audit activity in Firestore.'
                : 'Firebase client config is not active on this server.'}
          </p>
        </div>

        <div className="flex items-center gap-2">
          {firebaseUser ? (
            <>
              <button
                type="button"
                onClick={() => void loadCloudData()}
                disabled={loading}
                aria-label="Refresh Firestore profiles"
                className="inline-flex items-center gap-1.5 rounded-md border border-white/10 bg-white/5 px-3 py-1.5 text-xs text-neutral-200 hover:bg-white/10 disabled:opacity-50"
              >
                {loading ? <Loader2 size={13} className="animate-spin" /> : <RefreshCw size={13} />}
                Refresh
              </button>
              <button
                type="button"
                onClick={() => void signOutFirebase()}
                className="inline-flex items-center gap-1.5 rounded-md border border-white/10 bg-white/5 px-3 py-1.5 text-xs text-neutral-300 hover:bg-white/10 hover:text-white"
              >
                <LogOut size={13} />
                Sign Out
              </button>
            </>
          ) : (
            <button
              type="button"
              onClick={() => void signInWithGoogle()}
              disabled={signInBusy || !firebaseConfigured}
              className="inline-flex items-center gap-2 rounded-md bg-white px-3.5 py-2 text-xs font-medium text-black hover:bg-neutral-200 disabled:opacity-50"
            >
              {signInBusy ? <Loader2 size={13} className="animate-spin" /> : <Cloud size={13} />}
              {signInBusy ? 'Signing in…' : 'Sign in with Google'}
            </button>
          )}
        </div>
      </div>

      {(firebaseError || signInError || panelError) && (
        <div role="alert" className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-xs text-rose-300">
          {panelError || signInError || firebaseError}
        </div>
      )}

      {statusMessage && (
        <div className="rounded-lg border border-emerald-500/25 bg-emerald-500/10 px-4 py-3 text-xs text-emerald-300">
          {statusMessage}
        </div>
      )}

      {!firebaseUser ? (
        <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-white/5 bg-black/30 px-4 py-3 text-xs text-neutral-400">
          <div className="flex items-center gap-2">
            <ShieldCheck size={14} className="text-emerald-400 shrink-0" />
            <span>
              Firebase credentials stay in gitignored server config (<code className="text-neutral-200">firebase-applet-config.json</code> / env vars) and are never committed to Git.
            </span>
          </div>
          {projectId && (
            <span className="font-mono text-[11px] text-neutral-500">
              Project: {projectId}
            </span>
          )}
        </div>
      ) : (
        <div className="space-y-6">
          <form onSubmit={handleSubmit} className="rounded-xl border border-white/10 bg-black/30 p-4 space-y-4">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold uppercase tracking-wider text-neutral-400">
                {editingId ? 'Edit Environment Profile' : 'New Cloud Environment Profile'}
              </span>
              {editingId && (
                <button
                  type="button"
                  onClick={resetForm}
                  className="text-xs text-neutral-400 hover:text-white"
                >
                  Cancel edit
                </button>
              )}
            </div>

            <div className="grid gap-3 md:grid-cols-4">
              <div className="md:col-span-2">
                <label htmlFor="cloud-profile-name" className="block text-xs text-neutral-400 mb-1">
                  Environment Name
                </label>
                <input
                  id="cloud-profile-name"
                  type="text"
                  maxLength={MAX_WORKSPACE_NAME_LENGTH}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="e.g. Prod Cluster 01"
                  className="w-full rounded-md border border-white/10 bg-black/50 px-3 py-2 text-xs text-white placeholder:text-neutral-600"
                />
              </div>

              <div>
                <label htmlFor="cloud-profile-region" className="block text-xs text-neutral-400 mb-1">
                  Region
                </label>
                <select
                  id="cloud-profile-region"
                  value={region}
                  onChange={(e) => setRegion(e.target.value as WorkspaceRegion)}
                  className="w-full rounded-md border border-white/10 bg-black px-3 py-2 text-xs text-white"
                >
                  {VALID_REGIONS.map((item) => (
                    <option key={item} value={item}>
                      {item}
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label htmlFor="cloud-profile-cpu" className="block text-xs text-neutral-400 mb-1">
                    vCPU
                  </label>
                  <input
                    id="cloud-profile-cpu"
                    type="number"
                    min={1}
                    max={64}
                    value={cpuCores}
                    onChange={(e) => setCpuCores(e.target.value)}
                    className="w-full rounded-md border border-white/10 bg-black/50 px-3 py-2 text-xs text-white"
                  />
                </div>
                <div>
                  <label htmlFor="cloud-profile-ram" className="block text-xs text-neutral-400 mb-1">
                    RAM (GB)
                  </label>
                  <input
                    id="cloud-profile-ram"
                    type="number"
                    min={1}
                    max={256}
                    value={memoryGb}
                    onChange={(e) => setMemoryGb(e.target.value)}
                    className="w-full rounded-md border border-white/10 bg-black/50 px-3 py-2 text-xs text-white"
                  />
                </div>
              </div>
            </div>

            <div>
              <label htmlFor="cloud-profile-notes" className="block text-xs text-neutral-400 mb-1">
                Operator Notes
              </label>
              <input
                id="cloud-profile-notes"
                type="text"
                maxLength={MAX_NOTES_LENGTH}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Optional workload notes, network policy, or snapshot reference"
                className="w-full rounded-md border border-white/10 bg-black/50 px-3 py-2 text-xs text-white placeholder:text-neutral-600"
              />
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="inline-flex items-center gap-1.5 rounded-md bg-white px-3.5 py-2 text-xs font-medium text-black hover:bg-neutral-200 disabled:opacity-50"
            >
              {submitting ? <Loader2 size={13} className="animate-spin" /> : <Plus size={13} />}
              {editingId ? 'Save Changes' : 'Save Cloud Profile'}
            </button>
          </form>

          <div className="divide-y divide-white/5 rounded-xl border border-white/10">
            {profiles.map((profile) => (
              <div key={profile.id} className="flex flex-wrap items-center gap-3 px-4 py-3 text-xs">
                <span
                  className={`h-2 w-2 rounded-full shrink-0 ${
                    profile.status === 'ready'
                      ? 'bg-emerald-400'
                      : profile.status === 'stopped'
                        ? 'bg-amber-400'
                        : 'bg-neutral-600'
                  }`}
                />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <span className="font-medium text-white truncate">{profile.name}</span>
                    <span className="rounded border border-white/10 bg-white/5 px-1.5 py-0.5 font-mono text-[10px] text-neutral-400">
                      {profile.status}
                    </span>
                  </div>
                  <div className="text-neutral-400 mt-0.5">
                    {profile.region} · {profile.cpuCores} vCPU · {profile.memoryGb} GB RAM
                    {profile.notes ? ` · ${profile.notes}` : ''}
                  </div>
                </div>

                {profile.status !== 'archived' && (
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => void handleToggleStatus(profile)}
                      className="rounded border border-white/10 bg-white/5 px-2.5 py-1 text-neutral-200 hover:bg-white/10"
                    >
                      {profile.status === 'ready' ? 'Stop' : 'Start'}
                    </button>
                    <button
                      type="button"
                      aria-label={`Edit ${profile.name}`}
                      onClick={() => handleStartEdit(profile)}
                      className="inline-flex items-center gap-1 rounded border border-white/10 bg-white/5 px-2.5 py-1 text-neutral-200 hover:bg-white/10"
                    >
                      <Pencil size={11} />
                      Edit
                    </button>
                    <button
                      type="button"
                      aria-label={`Archive ${profile.name}`}
                      onClick={() => void handleArchive(profile)}
                      className="rounded border border-white/10 bg-white/5 px-2.5 py-1 text-neutral-400 hover:bg-white/10 hover:text-white"
                    >
                      Archive
                    </button>
                  </div>
                )}

                <button
                  type="button"
                  aria-label={`Delete ${profile.name}`}
                  onClick={() => void handleDelete(profile)}
                  className="inline-flex items-center gap-1 rounded border border-rose-500/20 bg-rose-500/10 px-2.5 py-1 text-rose-300 hover:bg-rose-500/20"
                >
                  <Trash2 size={11} />
                  Delete
                </button>
              </div>
            ))}

            {profiles.length === 0 && !loading && (
              <p className="px-4 py-6 text-center text-xs text-neutral-500">
                No cloud environment profiles saved yet. Create one above to store it in Firestore.
              </p>
            )}
          </div>

          {activityLogs.length > 0 && (
            <div className="space-y-2">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-neutral-500">
                Recent Firestore Audit Activity
              </div>
              <div className="space-y-1.5 text-xs">
                {activityLogs.slice(0, 5).map((item) => (
                  <div key={item.id} className="flex items-center justify-between text-neutral-400">
                    <span>
                      {item.action} · <span className="text-neutral-200">{item.target}</span>
                    </span>
                    <span className="text-[11px] text-neutral-500">{item.status}</span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
