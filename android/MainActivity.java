package app.gitrun.mobile;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.Intent;
import android.graphics.Color;
import android.net.Uri;
import android.os.Bundle;
import android.view.View;
import android.webkit.*;
import android.widget.Toast;
import java.io.*;
import java.nio.charset.StandardCharsets;
import java.util.Arrays;

public final class MainActivity extends Activity {
    private WebView web;
    private ValueCallback<Uri[]> picker;
    private String pending;
    private final String origin = "https://gitrun.invalid/";

    @Override protected void onCreate(Bundle state) {
        super.onCreate(state);
        getWindow().setStatusBarColor(Color.rgb(15,32,43));
        getWindow().setNavigationBarColor(Color.rgb(15,32,43));
        web = new WebView(this);
        setContentView(web);
        if(android.os.Build.VERSION.SDK_INT >= 35) {
            web.setOnApplyWindowInsetsListener((v,insets)->{
                android.graphics.Insets bars=insets.getInsets(android.view.WindowInsets.Type.systemBars() |
                    android.view.WindowInsets.Type.displayCutout() | android.view.WindowInsets.Type.ime());
                v.setPadding(bars.left,bars.top,bars.right,bars.bottom);
                return insets;
            });
        }
        WebSettings settings = web.getSettings();
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        web.setWebViewClient(new WebViewClient(){
            @Override public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest q){return true;}
            @Override public WebResourceResponse shouldInterceptRequest(WebView v, WebResourceRequest q){
                Uri u=q.getUrl();
                if (!q.isForMainFrame() && "https".equals(u.getScheme()) &&
                    "raw.githubusercontent.com".equals(u.getAuthority()) && "GET".equals(q.getMethod())) return null;
                for(String name: Arrays.asList("index.html","mobile.js","mobile.css")){
                    if((origin+name).equals(u.toString())){
                        String mime=name.endsWith(".js")?"application/javascript":name.endsWith(".css")?"text/css":"text/html";
                        try{return new WebResourceResponse(mime,"utf-8",getAssets().open(name));}
                        catch(IOException ignored){break;}
                    }
                }
                return new WebResourceResponse("text/plain","UTF-8",null);
            }
        });
        web.setWebChromeClient(new WebChromeClient(){
            @Override public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> cb, FileChooserParams params){
                if (picker!=null) picker.onReceiveValue(null);
                picker=cb;
                Intent i=new Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("*/*");
                try {startActivityForResult(i,1);}
                catch(Exception e){picker=null;cb.onReceiveValue(null);message("无法打开系统文件选择器");}
                return true;
            }
        });
        web.addJavascriptInterface(new Output(),"GitRunOutput");
        web.loadUrl(origin+"index.html");
    }

    private void message(String text){Toast.makeText(this,text,Toast.LENGTH_LONG).show();}

    private class Output {
        @JavascriptInterface public void send(String data, boolean asFile) {
            if(data==null || data.getBytes(StandardCharsets.UTF_8).length>196608) return;
            runOnUiThread(()->{
                if(!(origin+"index.html").equals(web.getUrl())) return;
                new AlertDialog.Builder(MainActivity.this)
                    .setTitle(asFile?"导出 YAML 文件？":"分享完整配置？")
                    .setMessage("原文可能包含密码或令牌。请核对内容和接收方。")
                    .setNegativeButton("取消",null)
                    .setPositiveButton(asFile?"选择位置":"选择应用",(dialog,which)->{
                        try {
                            if(asFile){
                                pending=data;
                                Intent save=new Intent(Intent.ACTION_CREATE_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE)
                                     .setType("application/octet-stream").putExtra(Intent.EXTRA_TITLE,"compose.yaml");
                                startActivityForResult(save,2);
                            }else{
                                Intent share=new Intent(Intent.ACTION_SEND).setType("text/plain")
                                    .putExtra(Intent.EXTRA_TEXT,data);
                                startActivity(Intent.createChooser(share,"分享 Compose 配置"));
                            }
                        }catch(Exception e){pending=null;message("设备上没有可用的处理程序");}
                    }).show();
            });
        }
    }

    @Override protected void onActivityResult(int request,int result,Intent data){
        super.onActivityResult(request,result,data);
        Uri u=result==RESULT_OK && data!=null ? data.getData():null;
        if(u!=null && !"content".equals(u.getScheme())) u=null;
        if(request==1 && picker!=null){
            picker.onReceiveValue(u==null ? null:new Uri[]{u});
            picker=null;
        }else if(request==2) {
            String text=pending;pending=null;
            if(u!=null && text!=null){
                try(OutputStream out=getContentResolver().openOutputStream(u,"wt")){
                    if(out==null)throw new IOException();
                    out.write(text.getBytes(StandardCharsets.UTF_8));
                    message("已保存配置");
                }catch(Exception e){message("保存失败，请重新选择文件位置");}
            }
        }
    }

    @Override public void onBackPressed(){
        web.evaluateJavascript("window.dismissPreview ? window.dismissPreview() : false",result->{
            if(!"true".equals(result)) finish();
        });
    }
    @Override protected void onDestroy(){
        web.removeJavascriptInterface("GitRunOutput");
        web.destroy();
        super.onDestroy();
    }
}
